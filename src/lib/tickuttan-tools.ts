import { eq } from 'drizzle-orm';
import { cities, movies, theatres } from '../db/schema.ts';
import { addDays, istDateKey } from './tickuttan-date.ts';

const IST_TZ = 'Asia/Kolkata';
const CACHE_TTL_MS = 5 * 60 * 1000;
const CAP = 1800;

interface CachedCity {
  id: number;
  slug: string;
  name: string;
  nameMl: string | null;
  district: string;
}

interface CachedMovie {
  id: number;
  slug: string;
  title: string;
  titleMl: string | null;
  status: string;
  releaseDate: string | null;
  languages: string[];
  genres: string[];
  rating: string | null;
  runtimeMin: number | null;
  certificate: string | null;
  synopsis: string | null;
  castCrew: { name: string; role: string; kind?: string }[];
}

interface CachedTheatre {
  id: number;
  slug: string;
  name: string;
  address: string;
  screensCount: number;
  amenities: string[];
  citySlug: string;
  cityName: string;
  district: string;
  formats: string[];
}

interface Dataset {
  loadedAt: number;
  cities: CachedCity[];
  movies: CachedMovie[];
  theatres: CachedTheatre[];
  shows: any[];
  generatedAt: string | null;
  coverageFirst: string;
  coverageLast: string;
}

let cache: { data: Dataset; expires: number } | null = null;

function parseJson<T>(v: unknown, fallback: T): T {
  if (Array.isArray(v)) return v as T;
  if (typeof v === 'string') {
    try {
      return JSON.parse(v) as T;
    } catch {
      return fallback;
    }
  }
  if (v == null) return fallback;
  return v as T;
}

export async function loadDataset(): Promise<Dataset> {
  if (cache && cache.expires > Date.now()) return cache.data;
  const { getDb } = await import('../db/index.ts');
  const { getAllCities, getGeneratedAt, getShowsInRange } = await import('../db/queries.ts');
  const db = getDb();
  const allCities = await getAllCities(db);
  const cityRows = allCities as CachedCity[];

  const movieRows = await db.select().from(movies);
  const theatreRows = await db
    .select({
      id: theatres.id,
      slug: theatres.slug,
      name: theatres.name,
      address: theatres.address,
      screensCount: theatres.screensCount,
      amenities: theatres.amenities,
      citySlug: cities.slug,
      cityName: cities.name,
      district: cities.district,
    })
    .from(theatres)
    .innerJoin(cities, eq(theatres.cityId, cities.id));

  const generatedAt = await getGeneratedAt(db);

  const todayKey = istDateKey(Date.now());
  const maxKey = addDays(todayKey, 7);
  const shows = await getShowsInRange(
    db,
    '',
    `${todayKey}T00:00:00+05:30`,
    `${maxKey}T23:59:59.999+05:30`,
    20000,
  );

  const moviesParsed: CachedMovie[] = movieRows.map((m) => ({
    id: m.id,
    slug: m.slug,
    title: m.title,
    titleMl: m.titleMl,
    status: m.status,
    releaseDate: m.releaseDate,
    languages: parseJson<string[]>(m.languages, []),
    genres: parseJson<string[]>(m.genres, []),
    rating: m.rating,
    runtimeMin: m.runtimeMin,
    certificate: m.certificate,
    synopsis: m.synopsis,
    castCrew: parseJson<{ name: string; role: string; kind?: string }[]>(m.castCrew, []),
  }));

  const theatresParsed: CachedTheatre[] = theatreRows.map((t) => ({
    id: t.id,
    slug: t.slug,
    name: t.name,
    address: t.address,
    screensCount: t.screensCount,
    amenities: parseJson<string[]>(t.amenities, []),
    citySlug: t.citySlug,
    cityName: t.cityName,
    district: t.district,
    formats: [],
  }));

  const formatsByTheatre = new Map<number, Set<string>>();
  for (const s of shows) {
    if (!formatsByTheatre.has(s.theatreId)) formatsByTheatre.set(s.theatreId, new Set());
    const f = (s.format || '').split(' · ')[0] || s.format;
    formatsByTheatre.get(s.theatreId)!.add(f);
  }
  for (const t of theatresParsed) {
    t.formats = [...(formatsByTheatre.get(t.id) ?? [])].sort();
  }

  let coverageFirst = todayKey;
  let coverageLast = maxKey;
  if (shows.length > 0) {
    coverageFirst = shows
      .reduce((a, s) => (s.startsAt < a ? s.startsAt : a), shows[0].startsAt)
      .slice(0, 10);
    coverageLast = shows
      .reduce((a, s) => (s.startsAt > a ? s.startsAt : a), shows[0].startsAt)
      .slice(0, 10);
  }

  const dataset: Dataset = {
    loadedAt: Date.now(),
    cities: cityRows,
    movies: moviesParsed,
    theatres: theatresParsed,
    shows,
    generatedAt,
    coverageFirst,
    coverageLast,
  };
  cache = { data: dataset, expires: Date.now() + CACHE_TTL_MS };
  return dataset;
}

export function clearCache() {
  cache = null;
}

// ---------- validators / helpers ----------

function str(v: unknown, max = 60): string | null {
  if (v == null) return null;
  const s = String(v).trim();
  if (!s || s.length > max) return null;
  return s;
}

function clamp(v: unknown, min: number, max: number, def: number): number {
  if (v == null) return def;
  const n = Number(v);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, Math.round(n)));
}

const VALID_STATUSES = ['now_showing', 'upcoming'];

function validDate(key: string, todayKey: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  const maxKey = addDays(todayKey, 7);
  return key >= todayKey && key <= maxKey;
}

export function findCity(dataset: Dataset, raw: unknown) {
  const s = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (!s) return null;
  let c = dataset.cities.find((x) => x.slug.toLowerCase() === s);
  if (c) return c;
  c = dataset.cities.find((x) => x.name.toLowerCase() === s);
  return c || null;
}

export function findTheatre(dataset: Dataset, raw: unknown) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  if (/^\d+$/.test(s)) {
    const id = Number(s);
    const t = dataset.theatres.find((x) => x.id === id);
    if (t) return t;
  }
  const lower = s.toLowerCase();
  const exact = dataset.theatres.find(
    (x) => x.name.toLowerCase() === lower || x.slug.toLowerCase() === lower,
  );
  if (exact) return exact;
  const contains = dataset.theatres.filter((x) => x.name.toLowerCase().includes(lower));
  if (contains.length === 1) return contains[0];
  if (contains.length > 1) return contains[0];
  // levenshtein
  let best: CachedTheatre | null = null;
  let bestD = Infinity;
  for (const t of dataset.theatres) {
    const d = levenshtein(t.name.toLowerCase(), lower);
    if (d < bestD) {
      bestD = d;
      best = t;
    }
  }
  if (best && bestD <= Math.max(2, Math.floor(s.length * 0.3))) return best;
  return null;
}

export function findMovie(dataset: Dataset, raw: unknown): CachedMovie | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  if (/^\d+$/.test(s)) {
    const id = Number(s);
    const m = dataset.movies.find((x) => x.id === id);
    if (m) return m;
  }
  const bySlug = dataset.movies.find((x) => x.slug.toLowerCase() === s.toLowerCase());
  if (bySlug) return bySlug;
  const exact = dataset.movies.find((x) => x.title.toLowerCase() === s.toLowerCase());
  if (exact) return exact;
  const lower = s.toLowerCase();
  const contains = dataset.movies.filter((x) => x.title.toLowerCase().includes(lower));
  if (contains.length >= 1) return contains[0];
  let best: CachedMovie | null = null;
  let bestD = Infinity;
  for (const m of dataset.movies) {
    const d = levenshtein(m.title.toLowerCase(), lower);
    if (d < bestD) {
      bestD = d;
      best = m;
    }
  }
  if (best && bestD <= Math.max(2, Math.floor(s.length * 0.3))) return best;
  return null;
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = cur;
  }
  return prev[b.length];
}

export function normalizeGenreList(genres: unknown): string[] {
  const out: string[] = [];
  for (const g of Array.isArray(genres) ? genres : []) {
    const parts = String(g)
      .split(/[/,&]/)
      .map((x) => x.trim())
      .filter(Boolean);
    for (const p of parts) {
      const name = p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();
      out.push(name);
    }
  }
  const seen = new Set<string>();
  const res: string[] = [];
  for (const g of out) {
    const key = g.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      res.push(g);
    }
  }
  return res;
}

function clean<T extends Record<string, unknown>>(o: T): T {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(o)) {
    if (o[k] !== undefined && o[k] !== null) out[k] = o[k];
  }
  return out as T;
}

export function capOutput(obj: Record<string, unknown>, limit = CAP): Record<string, unknown> {
  const json = JSON.stringify(obj);
  if (json.length <= limit) return obj;
  const arrKey = Object.keys(obj).find(
    (k) => Array.isArray(obj[k]) && (obj[k] as unknown[]).length > 0,
  );
  if (!arrKey) return obj;
  const out: Record<string, unknown> = { ...obj, [arrKey]: [...(obj[arrKey] as unknown[])] };
  let more = typeof obj.more === 'number' ? (obj.more as number) : 0;
  while ((out[arrKey] as unknown[]).length > 1 && JSON.stringify(out).length > limit) {
    (out[arrKey] as unknown[]).pop();
    more++;
  }
  out.more =
    more +
    (Array.isArray(obj[arrKey])
      ? (obj[arrKey] as unknown[]).length - (out[arrKey] as unknown[]).length
      : 0);
  // recalc more accurately
  const removed = (obj[arrKey] as unknown[]).length - (out[arrKey] as unknown[]).length;
  out.more = removed + (typeof obj.more === 'number' ? (obj.more as number) : 0);
  return out;
}

function time12(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('en-IN', {
      timeZone: IST_TZ,
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return iso;
  }
}

function priceStr(min: number | null, max: number | null): string {
  if (min == null) return 'N/A';
  if (max == null || min === max) return `₹${min}`;
  return `₹${min}-₹${max}`;
}

// ---------- tools ----------

export async function search_movies(args: Record<string, unknown> = {}) {
  const ds = await loadDataset();
  const status = args.status != null ? String(args.status) : null;
  if (status && !VALID_STATUSES.includes(status)) return { error: 'invalid status' };
  const query = args.query != null ? str(args.query) : null;
  if (args.query != null && !query) return { error: 'invalid query' };
  const city = args.city != null ? findCity(ds, args.city) : null;
  if (args.city != null && !city) return { error: 'unknown city' };
  const genre = args.genre != null ? str(args.genre, 30) : null;
  if (args.genre != null && !genre) return { error: 'invalid genre' };
  const language = args.language != null ? str(args.language, 30) : null;
  if (args.language != null && !language) return { error: 'invalid language' };
  const limit = clamp(args.limit, 1, 8, 8);

  const todayKey = istDateKey(Date.now());
  const nowMs = Date.now();
  const isReleased = (m: { releaseDate: string | null }) =>
    !m.releaseDate || m.releaseDate.slice(0, 10) <= todayKey;

  const citySlug = city?.slug;
  const districtSlugs = city
    ? new Set(ds.cities.filter((c) => c.district === city.district).map((c) => c.slug))
    : null;
  const showsByMovie = new Map<number, number>();
  const showsLangByMovie = new Map<number, Set<string>>();
  for (const s of ds.shows) {
    if (districtSlugs && !districtSlugs.has(s.citySlug)) continue;
    const sMs = new Date(s.startsAt).getTime();
    if (Number.isFinite(sMs) && sMs < nowMs) continue;
    showsByMovie.set(s.movieId, (showsByMovie.get(s.movieId) || 0) + 1);
    if (s.language) {
      let set = showsLangByMovie.get(s.movieId);
      if (!set) {
        set = new Set();
        showsLangByMovie.set(s.movieId, set);
      }
      set.add(String(s.language).toLowerCase());
    }
  }

  let candidates = ds.movies.slice();
  if (status === 'now_showing') {
    candidates = candidates.filter(
      (m) => (m.status === 'now_showing' || m.status === 're_release') && isReleased(m),
    );
  }
  if (status === 'upcoming') {
    candidates = candidates.filter((m) => m.status === 'coming_soon' || !isReleased(m));
  }
  if (city && status === 'now_showing') {
    // Only include movies that actually have remaining shows in the requested district
    candidates = candidates.filter((m) => (showsByMovie.get(m.id) || 0) > 0);
  }
  if (query) {
    const q = query.toLowerCase();
    candidates = candidates.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        (m.genres || []).some((g) => g.toLowerCase().includes(q)),
    );
  }
  if (genre) {
    const g = genre.toLowerCase();
    candidates = candidates.filter((m) =>
      (m.genres || []).some((x) => x.toLowerCase() === g || x.toLowerCase().includes(g)),
    );
  }
  if (language) {
    const l = language.toLowerCase();
    candidates = candidates.filter((m) => {
      const showLangs = showsLangByMovie.get(m.id);
      if (city && showLangs && showLangs.size > 0) return showLangs.has(l);
      return (m.languages || []).some((x) => x.toLowerCase() === l);
    });
  }

  candidates.sort(
    (a, b) =>
      (showsByMovie.get(b.id) || 0) - (showsByMovie.get(a.id) || 0) ||
      a.title.localeCompare(b.title),
  );

  const page = candidates.slice(0, limit).map((m) => ({
    t: m.title,
    id: m.id,
    langs: m.languages,
    genres: m.genres,
    rt: m.runtimeMin,
    cert: m.certificate,
    rating: m.rating,
    release: m.releaseDate,
    status: !isReleased(m) ? 'advance_booking' : m.status,
    shows: showsByMovie.get(m.id) || 0,
    page: `https://showscoutindia.vercel.app/movies/${m.slug}${citySlug ? `?city=${encodeURIComponent(citySlug)}` : ''}`,
  }));

  return capOutput({ movies: page, more: Math.max(0, candidates.length - page.length) });
}

export async function get_movie(args: Record<string, unknown> = {}) {
  const ds = await loadDataset();
  const movie = findMovie(ds, args.movie);
  if (!movie) return { error: 'movie not found' };

  const formats = [
    ...new Set(
      ds.shows
        .filter((s: any) => s.movieId === movie.id)
        .map((s: any) => (s.format || '').split(' · ')[0]),
    ),
  ];
  const crew = movie.castCrew || [];
  const cast = crew
    .filter((c) => c.kind === 'cast')
    .slice(0, 8)
    .map((c) => ({ name: c.name, role: c.role }));
  const director = crew.find((c) => c.kind === 'crew' && /director/i.test(c.role || ''));
  const writers = crew
    .filter((c) => c.kind === 'crew' && /writer/i.test(c.role || ''))
    .map((c) => c.name);
  const producers = crew
    .filter((c) => c.kind === 'crew' && /producer/i.test(c.role || ''))
    .map((c) => c.name);

  const result = clean({
    title: movie.title,
    id: movie.id,
    synopsis: (movie.synopsis || '').slice(0, 350),
    cast,
    director: director?.name,
    writers: writers.length ? writers : undefined,
    producers: producers.length ? producers : undefined,
    genres: movie.genres,
    runtime: movie.runtimeMin,
    cert: movie.certificate,
    rating: movie.rating,
    release: movie.releaseDate,
    langs: movie.languages,
    formats,
    page: `https://showscoutindia.vercel.app/movies/${movie.slug}`,
  });

  return capOutput(result);
}

export async function get_showtimes(args: Record<string, unknown> = {}) {
  const ds = await loadDataset();
  const todayKey = istDateKey(Date.now());
  const city = findCity(ds, args.city);
  if (!city) return { error: 'city required/unknown' };

  let startKey = todayKey;
  let endKey = todayKey;
  if (args.date != null) {
    const d = String(args.date).trim();
    if (!validDate(d, todayKey)) return { error: 'date out of range' };
    startKey = endKey = d;
  }
  if (args.date_to != null) {
    const d = String(args.date_to).trim();
    if (!validDate(d, todayKey)) return { error: 'date out of range' };
    endKey = d;
    if (endKey < startKey) return { error: 'invalid range' };
  }

  const movie = args.movie != null ? findMovie(ds, args.movie) : null;
  if (args.movie != null && !movie) return { error: 'movie not found' };
  const theatreFilter = args.theatre != null ? str(args.theatre) : null;
  if (args.theatre != null && !theatreFilter) return { error: 'invalid theatre' };
  const language = args.language != null ? str(args.language, 30) : null;
  if (args.language != null && !language) return { error: 'invalid language' };
  const format = args.format != null ? str(args.format, 20) : null;
  if (args.format != null && !format) return { error: 'invalid format' };
  const sort = args.sort != null ? String(args.sort) : 'time';
  if (!['time', 'price'].includes(sort)) return { error: 'invalid sort' };
  const limit = clamp(args.limit, 1, 12, 12);

  const districtSlugs = new Set(
    ds.cities.filter((c) => c.district === city.district).map((c) => c.slug),
  );

  let filtered = ds.shows.filter((s: any) => {
    if (!districtSlugs.has(s.citySlug)) return false;
    const d = s.startsAt.slice(0, 10);
    if (d < startKey || d > endKey) return false;
    if (movie && s.movieId !== movie.id) return false;
    if (theatreFilter && !s.theatreName.toLowerCase().includes(theatreFilter.toLowerCase()))
      return false;
    if (language && s.language.toLowerCase() !== language.toLowerCase()) return false;
    if (format && !(s.format || '').toLowerCase().includes(format.toLowerCase())) return false;
    return true;
  });

  if (sort === 'price') {
    filtered = [...filtered].sort(
      (a, b) =>
        (a.minPriceInr ?? 999999) - (b.minPriceInr ?? 999999) ||
        a.startsAt.localeCompare(b.startsAt),
    );
  } else {
    filtered = [...filtered].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  }

  const total = filtered.length;
  const page = filtered.slice(0, limit).map((s: any) =>
    clean({
      movie: s.movieTitle,
      theatre: s.theatreName,
      area: s.cityName,
      date: s.startsAt.slice(0, 10),
      time: time12(s.startsAt),
      format: s.format,
      lang: s.language,
      price: priceStr(s.minPriceInr, s.maxPriceInr),
      avail: s.prices?.[0]?.status || 'available',
      book: s.prices?.[0]?.bookingUrl,
    }),
  );

  return capOutput({ shows: page, more: Math.max(0, total - page.length) });
}

export async function list_genres(args: Record<string, unknown> = {}) {
  const ds = await loadDataset();
  const city = args.city != null ? findCity(ds, args.city) : null;
  if (args.city != null && !city) return { error: 'unknown city' };

  let movies = ds.movies.filter((m) => m.status === 'now_showing' || m.status === 're_release');
  if (city) {
    const districtSlugs = new Set(
      ds.cities.filter((c) => c.district === city.district).map((c) => c.slug),
    );
    const movieIds = new Set(
      ds.shows.filter((s: any) => districtSlugs.has(s.citySlug)).map((s: any) => s.movieId),
    );
    movies = movies.filter((m) => movieIds.has(m.id));
  }

  const counts = new Map<string, number>();
  for (const m of movies) {
    const genres = normalizeGenreList(m.genres);
    for (const g of genres) {
      counts.set(g, (counts.get(g) || 0) + 1);
    }
  }
  const items = [...counts.entries()]
    .map(([genre, count]) => ({ genre, count }))
    .sort((a, b) => b.count - a.count || a.genre.localeCompare(b.genre));

  return capOutput({ genres: items, more: 0 });
}

export async function list_theatres(args: Record<string, unknown> = {}) {
  const ds = await loadDataset();
  const city = findCity(ds, args.city);
  if (!city) return { error: 'city required/unknown' };
  const query = args.query != null ? str(args.query) : null;
  if (args.query != null && !query) return { error: 'invalid query' };
  const format = args.format != null ? str(args.format, 20) : null;
  if (args.format != null && !format) return { error: 'invalid format' };
  const limit = clamp(args.limit, 1, 10, 10);

  const districtSlugs = new Set(
    ds.cities.filter((c) => c.district === city.district).map((c) => c.slug),
  );
  let theatres = ds.theatres.filter((t) => districtSlugs.has(t.citySlug));
  if (query) {
    const q = query.toLowerCase();
    theatres = theatres.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        (t.amenities || []).some((a) => a.toLowerCase().includes(q)),
    );
  }
  if (format) {
    const f = format.toLowerCase();
    theatres = theatres.filter((t) => (t.formats || []).some((x) => x.toLowerCase().includes(f)));
  }

  const showCountByTheatre = new Map<number, number>();
  for (const s of ds.shows)
    showCountByTheatre.set(s.theatreId, (showCountByTheatre.get(s.theatreId) || 0) + 1);
  theatres.sort(
    (a, b) =>
      (showCountByTheatre.get(b.id) || 0) - (showCountByTheatre.get(a.id) || 0) ||
      a.name.localeCompare(b.name),
  );

  const total = theatres.length;
  const items = theatres.slice(0, limit).map((t) =>
    clean({
      name: t.name,
      area: t.cityName,
      address: t.address,
      amenities: t.amenities,
      formats: t.formats,
      screens: t.screensCount,
      page: `https://showscoutindia.vercel.app/theatres/${t.slug}${t.citySlug ? `?city=${encodeURIComponent(t.citySlug)}` : ''}`,
    }),
  );

  return capOutput({ theatres: items, more: Math.max(0, total - items.length) });
}

export async function get_theatre(args: Record<string, unknown> = {}) {
  const ds = await loadDataset();
  const theatre = findTheatre(ds, args.theatre);
  if (!theatre) return { error: 'theatre not found' };
  const todayKey = istDateKey(Date.now());
  const todayShows = ds.shows.filter(
    (s: any) => s.theatreId === theatre.id && s.startsAt.slice(0, 10) === todayKey,
  );
  const moviesToday = [...new Set(todayShows.map((s: any) => s.movieTitle))];

  const result = clean({
    name: theatre.name,
    area: theatre.cityName,
    address: theatre.address,
    amenities: theatre.amenities,
    formats: theatre.formats,
    screens: theatre.screensCount,
    page: `https://showscoutindia.vercel.app/theatres/${theatre.slug}${theatre.citySlug ? `?city=${encodeURIComponent(theatre.citySlug)}` : ''}`,
    today_movies: moviesToday,
    today_shows: todayShows.length,
  });

  return capOutput(result);
}

export async function get_release_calendar(args: Record<string, unknown> = {}) {
  const ds = await loadDataset();
  const from = args.from != null ? String(args.from).trim() : istDateKey(Date.now());
  const to = args.to != null ? String(args.to).trim() : addDays(istDateKey(Date.now()), 30);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return { error: 'invalid from' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(to)) return { error: 'invalid to' };

  const lang = args.language != null ? str(args.language, 30) : null;
  if (args.language != null && !lang) return { error: 'invalid language' };
  const genre = args.genre != null ? str(args.genre, 30) : null;
  if (args.genre != null && !genre) return { error: 'invalid genre' };
  const limit = clamp(args.limit, 1, 10, 10);

  let movies = ds.movies.filter((m) => m.status === 'coming_soon' || m.status === 're_release');
  movies = movies.filter(
    (m) => (m.releaseDate || '9999') >= from && (m.releaseDate || '9999') <= to,
  );
  if (lang)
    movies = movies.filter((m) =>
      (m.languages || []).some((l) => l.toLowerCase() === lang.toLowerCase()),
    );
  if (genre)
    movies = movies.filter((m) =>
      (m.genres || []).some((g) => g.toLowerCase().includes(genre.toLowerCase())),
    );
  movies.sort((a, b) => (a.releaseDate || '9999').localeCompare(b.releaseDate || '9999'));

  const items = movies.slice(0, limit).map((m) =>
    clean({
      title: m.title,
      date: m.releaseDate || 'TBA',
      langs: m.languages,
      genres: m.genres,
      status: m.status,
    }),
  );

  return capOutput({ releases: items, more: Math.max(0, movies.length - items.length) });
}

export async function list_cities() {
  const ds = await loadDataset();
  const items = ds.cities.map((c) => ({ slug: c.slug, name: c.name }));
  const result = {
    coverage: `${ds.coverageFirst} to ${ds.coverageLast}`,
    updated: ds.generatedAt,
    cities: items,
  };
  return capOutput(result);
}

const SITE_INFO: Record<string, string> = {
  how_it_works:
    'ShowScout compares showtimes and ticket prices across Kerala theatres. Search by city, movie or theatre, compare times and prices, then book on the linked booking site.',
  supported_cities:
    'Covers 83 towns across 14 districts of Kerala. Use list_cities for the full list.',
  price_comparison:
    'Shows price ranges per show from multiple booking sources. Prices are indicative; confirm on the booking page.',
  booking:
    'ShowScout does not sell tickets. Booking links open the booking partner site where you complete purchase.',
  contact: 'Report bugs or issues via the Report Bug option in the site menu.',
  faq: 'Prices and availability come from partners and may change. Confirm final price and timing on the booking page. ShowScout covers the next 7 days of showtimes.',
};

export async function get_site_info(args: Record<string, unknown> = {}) {
  const topic = args.topic != null ? str(args.topic, 40) : null;
  if (!topic) return { error: 'topic required' };
  const key = topic.toLowerCase().replace(/\s+/g, '_');
  if (!(key in SITE_INFO)) return { error: 'unknown topic' };
  return { topic: key, info: SITE_INFO[key] };
}

// ---------- dispatch ----------

export const TOOL_NAMES = [
  'search_movies',
  'get_movie',
  'get_showtimes',
  'list_genres',
  'list_theatres',
  'get_theatre',
  'get_release_calendar',
  'list_cities',
  'get_site_info',
] as const;

export async function runTool(name: string, args: unknown): Promise<Record<string, unknown>> {
  const a = (args && typeof args === 'object' ? args : {}) as Record<string, unknown>;
  try {
    switch (name) {
      case 'search_movies':
        return await search_movies(a);
      case 'get_movie':
        return await get_movie(a);
      case 'get_showtimes':
        return await get_showtimes(a);
      case 'list_genres':
        return await list_genres(a);
      case 'list_theatres':
        return await list_theatres(a);
      case 'get_theatre':
        return await get_theatre(a);
      case 'get_release_calendar':
        return await get_release_calendar(a);
      case 'list_cities':
        return await list_cities();
      case 'get_site_info':
        return await get_site_info(a);
      default:
        return { error: 'unknown tool' };
    }
  } catch (e) {
    return { error: 'tool failed' };
  }
}

export const TOOL_SCHEMAS = [
  {
    type: 'function',
    function: {
      name: 'search_movies',
      description: 'Search movies by query, city, genre, language, status.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Title or keyword.' },
          city: { type: 'string', description: 'City slug or name.' },
          genre: { type: 'string', description: 'Genre filter.' },
          language: { type: 'string', description: 'Language filter.' },
          status: { type: 'string', enum: ['now_showing', 'upcoming'] },
          limit: { type: 'integer', description: 'Max 8.' },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_movie',
      description: 'Full details for one movie by id or title.',
      parameters: {
        type: 'object',
        properties: {
          movie: { type: 'string', description: 'Movie id or title.' },
        },
        required: ['movie'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_showtimes',
      description: 'Showtimes and prices for a city and date range.',
      parameters: {
        type: 'object',
        properties: {
          movie: { type: 'string', description: 'Movie id or title.' },
          theatre: { type: 'string', description: 'Theatre name filter.' },
          city: { type: 'string', description: 'City slug or name.' },
          date: { type: 'string', description: 'YYYY-MM-DD.' },
          date_to: { type: 'string', description: 'YYYY-MM-DD.' },
          language: { type: 'string', description: 'Language filter.' },
          format: { type: 'string', description: '2D, 3D, IMAX, 4DX.' },
          sort: { type: 'string', enum: ['time', 'price'] },
          limit: { type: 'integer', description: 'Max 12.' },
        },
        required: ['city'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_genres',
      description: 'Genres with movie counts now showing.',
      parameters: {
        type: 'object',
        properties: {
          city: { type: 'string', description: 'City slug or name.' },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_theatres',
      description: 'Theatres in a city with amenities and formats.',
      parameters: {
        type: 'object',
        properties: {
          city: { type: 'string', description: 'City slug or name.' },
          query: { type: 'string', description: 'Name or amenity filter.' },
          format: { type: 'string', description: 'Format filter.' },
          limit: { type: 'integer', description: 'Max 10.' },
        },
        required: ['city'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_theatre',
      description: 'Theatre details plus today movies.',
      parameters: {
        type: 'object',
        properties: {
          theatre: { type: 'string', description: 'Theatre name or id.' },
        },
        required: ['theatre'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_release_calendar',
      description: 'Upcoming movie releases by date.',
      parameters: {
        type: 'object',
        properties: {
          from: { type: 'string', description: 'YYYY-MM-DD.' },
          to: { type: 'string', description: 'YYYY-MM-DD.' },
          language: { type: 'string', description: 'Language filter.' },
          genre: { type: 'string', description: 'Genre filter.' },
          limit: { type: 'integer', description: 'Max 10.' },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_cities',
      description: 'Cities covered plus showtime coverage.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_site_info',
      description: 'Facts about how ShowScout works.',
      parameters: {
        type: 'object',
        properties: {
          topic: {
            type: 'string',
            enum: [
              'how_it_works',
              'supported_cities',
              'price_comparison',
              'booking',
              'contact',
              'faq',
            ],
          },
        },
        required: ['topic'],
        additionalProperties: false,
      },
    },
  },
];

export async function buildIndex(citySlug: string): Promise<string> {
  const ds = await loadDataset();
  const city = citySlug ? findCity(ds, citySlug) : null;
  const districtSlugs = city
    ? new Set(ds.cities.filter((c) => c.district === city.district).map((c) => c.slug))
    : null;

  const todayKey = istDateKey(Date.now());
  const nowMs = Date.now();
  const isReleased = (m: { releaseDate: string | null }) =>
    !m.releaseDate || m.releaseDate.slice(0, 10) <= todayKey;

  let nowShowing = ds.movies.filter(
    (m) => (m.status === 'now_showing' || m.status === 're_release') && isReleased(m),
  );
  if (city && districtSlugs) {
    const movieIds = new Set(
      ds.shows
        .filter((s: any) => {
          if (!districtSlugs.has(s.citySlug)) return false;
          const ms = new Date(s.startsAt).getTime();
          return !Number.isFinite(ms) || ms >= nowMs;
        })
        .map((s: any) => s.movieId),
    );
    nowShowing = nowShowing.filter((m) => movieIds.has(m.id));
  }
  // Include language tags in the index so the model never guesses a movie's language
  const titles = nowShowing
    .map((m) => {
      const langs = (m.languages || []).join('/');
      return langs ? `${m.title} [${langs}]` : m.title;
    })
    .slice(0, 25);
  let more = nowShowing.length - titles.length;

  const g = await list_genres(city ? { city: city.slug } : {});
  const genreStr = ((g.genres as { genre: string; count: number }[]) || [])
    .slice(0, 12)
    .map((x) => `${x.genre}(${x.count})`)
    .join(', ');

  const cityLine = city ? `Selected city: ${city.name}` : 'Selected city: none';
  const coverage = `COVERAGE: ${ds.coverageFirst} to ${ds.coverageLast}; cities: ${ds.cities.length}; updated ${ds.generatedAt || 'N/A'}`;

  let text = [
    cityLine,
    coverage,
    `GENRES: ${genreStr}`,
    `NOW SHOWING: ${titles.join(', ')}${more > 0 ? ` (+${more} more)` : ''}`,
  ].join('\n');
  while (text.length > 900 && titles.length > 10) {
    titles.pop();
    more++;
    text = [
      cityLine,
      coverage,
      `GENRES: ${genreStr}`,
      `NOW SHOWING: ${titles.join(', ')}${more > 0 ? ` (+${more} more)` : ''}`,
    ].join('\n');
  }
  return text;
}
