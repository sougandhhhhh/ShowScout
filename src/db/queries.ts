import { and, asc, eq, gte, inArray, lte } from 'drizzle-orm';
import {
  DISTRICT_SLUG_ALIASES,
  getNearestDistricts,
  toCanonicalDistrictSlug,
  toDistrictSlug,
} from '../lib/districts.ts';
import { getTodayEndISTIso, parseRatingScore } from '../lib/format.ts';
import { haversineKm } from '../lib/geo.ts';
import type { ShowScoutDb } from './index.ts';
import {
  bookingSources,
  cities,
  movies,
  screens,
  showPrices,
  shows,
  siteMeta,
  theatres,
} from './schema.ts';

function formatAmenities(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    const label = String(item).trim();
    return label.toLowerCase() === 'cancellation' ? 'Cancellation available' : label;
  });
}

export interface CitySummary {
  id: number;
  slug: string;
  name: string;
  nameMl: string | null;
  district: string;
}

export interface DistrictSummary {
  slug: string;
  name: string;
  cityCount: number;
  theatreCount: number;
  showCount: number;
}

export interface PriceQuote {
  sourceSlug: string;
  sourceName: string;
  priceInr: number;
  status: string;
  bookingUrl: string;
  fetchedAt: string;
}

export interface ShowWithDetails {
  id: number;
  movieId: number;
  movieSlug: string;
  movieTitle: string;
  movieTitleMl: string | null;
  posterUrl: string | null;
  runtimeMin: number | null;
  certificate: string | null;
  movieRating: string | null;
  movieReleaseDate?: string | null;
  movieGenres: string[];
  theatreId: number;
  theatreSlug: string;
  theatreName: string;
  theatreNameMl: string | null;
  theatreAddress: string;
  theatreAddressMl: string | null;
  citySlug: string;
  cityName: string;
  screenName: string;
  startsAt: string;
  language: string;
  format: string;
  minPriceInr: number | null;
  maxPriceInr: number | null;
  prices: PriceQuote[];
}

export interface TrendingMovie {
  id: number;
  slug: string;
  title: string;
  titleMl: string | null;
  posterUrl: string | null;
  runtimeMin: number | null;
  certificate: string | null;
  status: 'now_showing' | 'coming_soon' | 're_release';
  releaseDate: string | null;
  languages: string[];
  rating: string | null;
  synopsis: string | null;
  showCount: number;
  todayShowCount: number;
  theatreCount: number;
  minPriceInr: number | null;
  nextShowAt: string | null;
}

export interface TheatreSummary {
  id: number;
  slug: string;
  name: string;
  nameMl: string | null;
  address: string;
  addressMl: string | null;
  lat: number | null;
  lng: number | null;
  screensCount: number;
  amenities: string[];
  localLogoPath: string | null;
  citySlug: string;
  cityName: string;
  cityNameMl: string | null;
  district: string;
  showCount: number;
  todayShowCount: number;
  movieCount: number;
  formats: string[];
}

export interface SearchDocument {
  id: string;
  kind: 'movie' | 'theatre' | 'city';
  title: string;
  titleMl: string;
  subtitle: string;
  subtitleMl: string;
  url: string;
  keywords: string;
  districtSlug?: string;
  citySlug?: string;
  likeScore?: number;
}

interface ResolvedScope {
  cityIds: number[];
  theatreIds: number[];
  theatrePriority: Map<number, number>; // 0 = selected sub-city, 1 = same district, 2 = cross-border <= 25km
  theatreDistanceKm: Map<number, number>;
  isDistrictScope: boolean;
  districtName: string | null;
}

/**
 * Resolves a city/district slug to matching cities and theatres.
 * - District scope: all cities & theatres in that district (priority 0).
 * - Sub-city scope: selected sub-city theatres (priority 0) + whole parent district (priority 1)
 *   + cross-border theatres within 25 km (priority 2), so small towns always have rich results
 *   while sorting their own theatres/movies/shows first.
 */
async function resolveCityScope(db: ShowScoutDb, slug: string): Promise<ResolvedScope> {
  const normalized = slug.toLowerCase().trim();
  const canonicalDistrict = DISTRICT_SLUG_ALIASES[normalized] ?? normalized;

  const [allCities, allTheatres] = await Promise.all([
    db
      .select({
        id: cities.id,
        slug: cities.slug,
        name: cities.name,
        district: cities.district,
        latitude: cities.latitude,
        longitude: cities.longitude,
      })
      .from(cities),
    db
      .select({
        id: theatres.id,
        cityId: theatres.cityId,
        lat: theatres.lat,
        lng: theatres.lng,
      })
      .from(theatres),
  ]);

  const cityById = new Map(allCities.map((c) => [c.id, c]));
  const districtMatch = allCities.filter(
    (c) => toCanonicalDistrictSlug(c.district) === canonicalDistrict,
  );
  const directCity = allCities.find((c) => c.slug === normalized);

  const isDistrictLevel =
    districtMatch.length > 0 &&
    (normalized === canonicalDistrict || !directCity || Boolean(DISTRICT_SLUG_ALIASES[normalized]));

  if (isDistrictLevel) {
    const cityIdSet = new Set(districtMatch.map((c) => c.id));
    const theatreIds: number[] = [];
    const theatrePriority = new Map<number, number>();
    const theatreDistanceKm = new Map<number, number>();
    for (const t of allTheatres) {
      if (cityIdSet.has(t.cityId)) {
        theatreIds.push(t.id);
        theatrePriority.set(t.id, 0);
        theatreDistanceKm.set(t.id, 0);
      }
    }
    return {
      cityIds: districtMatch.map((c) => c.id),
      theatreIds,
      theatrePriority,
      theatreDistanceKm,
      isDistrictScope: true,
      districtName: districtMatch[0].district,
    };
  }

  if (directCity) {
    const targetCanonicalDist = toCanonicalDistrictSlug(directCity.district);
    const cityIds = new Set<number>([directCity.id]);
    const theatreIds: number[] = [];
    const theatrePriority = new Map<number, number>();
    const theatreDistanceKm = new Map<number, number>();

    for (const c of allCities) {
      if (toCanonicalDistrictSlug(c.district) === targetCanonicalDist) {
        cityIds.add(c.id);
      }
    }

    for (const t of allTheatres) {
      const tCity = cityById.get(t.cityId);
      const distKm =
        directCity.latitude != null &&
        directCity.longitude != null &&
        t.lat != null &&
        t.lng != null
          ? Math.round(haversineKm(directCity.latitude, directCity.longitude, t.lat, t.lng) * 10) /
            10
          : 0;

      if (t.cityId === directCity.id) {
        theatreIds.push(t.id);
        theatrePriority.set(t.id, 0);
        theatreDistanceKm.set(t.id, distKm);
      } else if (tCity && toCanonicalDistrictSlug(tCity.district) === targetCanonicalDist) {
        theatreIds.push(t.id);
        theatrePriority.set(t.id, 1);
        theatreDistanceKm.set(t.id, distKm);
      } else if (
        directCity.latitude != null &&
        directCity.longitude != null &&
        t.lat != null &&
        t.lng != null &&
        distKm <= 25
      ) {
        cityIds.add(t.cityId);
        theatreIds.push(t.id);
        theatrePriority.set(t.id, 2);
        theatreDistanceKm.set(t.id, distKm);
      }
    }

    return {
      cityIds: [...cityIds],
      theatreIds,
      theatrePriority,
      theatreDistanceKm,
      isDistrictScope: false,
      districtName: directCity.district,
    };
  }

  return {
    cityIds: [],
    theatreIds: [],
    theatrePriority: new Map(),
    theatreDistanceKm: new Map(),
    isDistrictScope: false,
    districtName: null,
  };
}

export async function getGeneratedAt(db: ShowScoutDb): Promise<string | null> {
  const rows = await db
    .select({ value: siteMeta.value })
    .from(siteMeta)
    .where(eq(siteMeta.key, 'generated_at'))
    .limit(1);
  return rows[0]?.value ?? null;
}

function getShowPriceRange(
  prices: PriceQuote[],
  storedMaxPrice: number | null,
): { minPriceInr: number | null; maxPriceInr: number | null } {
  const minPriceInr = prices.length > 0 ? prices[0].priceInr : null;
  let maxPriceInr = storedMaxPrice ?? null;
  for (const p of prices) {
    if (maxPriceInr == null || p.priceInr > maxPriceInr) {
      maxPriceInr = p.priceInr;
    }
  }
  return { minPriceInr, maxPriceInr };
}

async function fetchPricesByShowIds(
  db: ShowScoutDb,
  showIds: number[],
): Promise<Map<number, PriceQuote[]>> {
  const map = new Map<number, PriceQuote[]>();
  if (showIds.length === 0) return map;

  const chunkSize = 80;
  for (let i = 0; i < showIds.length; i += chunkSize) {
    const chunk = showIds.slice(i, i + chunkSize);
    const rows = await db
      .select({
        showId: showPrices.showId,
        sourceSlug: bookingSources.slug,
        sourceName: bookingSources.name,
        priceInr: showPrices.priceInr,
        status: showPrices.status,
        bookingUrl: showPrices.bookingUrl,
        fetchedAt: showPrices.fetchedAt,
      })
      .from(showPrices)
      .innerJoin(bookingSources, eq(showPrices.sourceId, bookingSources.id))
      .where(inArray(showPrices.showId, chunk))
      .orderBy(asc(showPrices.priceInr));

    for (const row of rows) {
      const list = map.get(row.showId) ?? [];
      list.push({
        sourceSlug: row.sourceSlug,
        sourceName: row.sourceName,
        priceInr: row.priceInr,
        status: row.status ?? 'available',
        bookingUrl: row.bookingUrl,
        fetchedAt: row.fetchedAt,
      });
      map.set(row.showId, list);
    }
  }

  return map;
}

export async function getNearestDistrictWithShows(
  db: ShowScoutDb,
  currentCitySlug: string,
  currentDistrictName?: string | null,
  movieId?: number,
): Promise<{ slug: string; name: string }> {
  let originKey = currentDistrictName?.trim() || '';

  if (!originKey && currentCitySlug.trim()) {
    const normalized = currentCitySlug.toLowerCase().trim();
    const cityRow = await db
      .select({ district: cities.district })
      .from(cities)
      .where(eq(cities.slug, normalized))
      .limit(1);
    originKey = cityRow[0]?.district ?? currentCitySlug;
  }

  const candidates = getNearestDistricts(originKey || 'ernakulam');
  if (candidates.length === 0) {
    return { slug: 'ernakulam', name: 'Ernakulam' };
  }

  const nowIso = new Date().toISOString();
  const baseCondition =
    movieId != null
      ? and(gte(shows.startsAt, nowIso), eq(shows.movieId, movieId))
      : gte(shows.startsAt, nowIso);

  const activeRows = await db
    .select({ district: cities.district })
    .from(shows)
    .innerJoin(screens, eq(shows.screenId, screens.id))
    .innerJoin(theatres, eq(screens.theatreId, theatres.id))
    .innerJoin(cities, eq(theatres.cityId, cities.id))
    .where(baseCondition);

  const activeDistricts = new Set(activeRows.map((r) => toCanonicalDistrictSlug(r.district)));
  const best = candidates.find((d) => activeDistricts.has(d.slug)) ?? candidates[0];

  return { slug: best.slug, name: best.name };
}

const CATALOG_CACHE_TTL_MS = 10 * 60_000;
let citiesCache: { data: CitySummary[]; expiresAt: number } | null = null;
let districtSummariesCache: { data: DistrictSummary[]; expiresAt: number } | null = null;

export async function getAllCities(db: ShowScoutDb): Promise<CitySummary[]> {
  const now = Date.now();
  if (citiesCache && citiesCache.expiresAt > now) {
    return citiesCache.data;
  }
  const rows = await db
    .select({
      id: cities.id,
      slug: cities.slug,
      name: cities.name,
      nameMl: cities.nameMl,
      district: cities.district,
    })
    .from(cities)
    .orderBy(asc(cities.district), asc(cities.name));
  citiesCache = { data: rows, expiresAt: now + CATALOG_CACHE_TTL_MS };
  return rows;
}

export async function getDistrictSummaries(db: ShowScoutDb): Promise<DistrictSummary[]> {
  const now = Date.now();
  if (districtSummariesCache && districtSummariesCache.expiresAt > now) {
    return districtSummariesCache.data;
  }
  const [cityRows, theatreRows, showRows] = await Promise.all([
    db.select({ id: cities.id, district: cities.district }).from(cities),
    db.select({ id: theatres.id, cityId: theatres.cityId }).from(theatres),
    db
      .select({ showId: shows.id, cityId: theatres.cityId })
      .from(shows)
      .innerJoin(screens, eq(shows.screenId, screens.id))
      .innerJoin(theatres, eq(screens.theatreId, theatres.id)),
  ]);

  const districtByCityId = new Map<number, string>();
  const map = new Map<string, DistrictSummary>();

  for (const c of cityRows) {
    districtByCityId.set(c.id, c.district);
    const existing = map.get(c.district);
    if (existing) {
      existing.cityCount += 1;
    } else {
      map.set(c.district, {
        slug: toDistrictSlug(c.district),
        name: c.district,
        cityCount: 1,
        theatreCount: 0,
        showCount: 0,
      });
    }
  }

  for (const t of theatreRows) {
    const dist = districtByCityId.get(t.cityId);
    const entry = dist ? map.get(dist) : undefined;
    if (entry) entry.theatreCount += 1;
  }

  for (const s of showRows) {
    const dist = districtByCityId.get(s.cityId);
    const entry = dist ? map.get(dist) : undefined;
    if (entry) entry.showCount += 1;
  }

  const result = [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  districtSummariesCache = { data: result, expiresAt: Date.now() + CATALOG_CACHE_TTL_MS };
  return result;
}

export async function getCityBySlug(db: ShowScoutDb, slug: string): Promise<CitySummary | null> {
  const normalized = slug.toLowerCase().trim();
  const rows = await db
    .select({
      id: cities.id,
      slug: cities.slug,
      name: cities.name,
      nameMl: cities.nameMl,
      district: cities.district,
    })
    .from(cities)
    .where(eq(cities.slug, normalized))
    .limit(1);

  if (rows[0]) return rows[0];

  // Fallback: match district slug (e.g. /city/thiruvananthapuram -> Thiruvananthapuram district)
  const canonical = DISTRICT_SLUG_ALIASES[normalized] ?? normalized;
  const allCities = await db
    .select({
      id: cities.id,
      slug: cities.slug,
      name: cities.name,
      nameMl: cities.nameMl,
      district: cities.district,
    })
    .from(cities);

  const districtCity = allCities.find((c) => toCanonicalDistrictSlug(c.district) === canonical);
  if (districtCity) {
    return {
      ...districtCity,
      slug: canonical,
      name: districtCity.district,
    };
  }

  return null;
}

export async function getShowsStartingSoon(
  db: ShowScoutDb,
  citySlug: string,
  limit = 12,
  lookaheadHours = 18,
): Promise<ShowWithDetails[]> {
  const scope = await resolveCityScope(db, citySlug);
  if (scope.theatreIds.length === 0) return [];

  const now = new Date();
  const windowStart = new Date(now.getTime() - 15 * 60_000).toISOString();
  const windowEnd = new Date(now.getTime() + lookaheadHours * 60 * 60_000).toISOString();

  let rows = await db
    .select({
      id: shows.id,
      movieId: movies.id,
      movieSlug: movies.slug,
      movieTitle: movies.title,
      movieTitleMl: movies.titleMl,
      posterUrl: movies.posterUrl,
      runtimeMin: movies.runtimeMin,
      certificate: movies.certificate,
      movieRating: movies.rating,
      movieGenres: movies.genres,
      theatreId: theatres.id,
      theatreSlug: theatres.slug,
      theatreName: theatres.name,
      theatreNameMl: theatres.nameMl,
      theatreAddress: theatres.address,
      theatreAddressMl: theatres.addressMl,
      citySlug: cities.slug,
      cityName: cities.name,
      screenName: screens.name,
      startsAt: shows.startsAt,
      language: shows.language,
      format: shows.format,
      priceMax: shows.priceMax,
    })
    .from(shows)
    .innerJoin(movies, eq(shows.movieId, movies.id))
    .innerJoin(screens, eq(shows.screenId, screens.id))
    .innerJoin(theatres, eq(screens.theatreId, theatres.id))
    .innerJoin(cities, eq(theatres.cityId, cities.id))
    .where(
      and(
        inArray(theatres.id, scope.theatreIds),
        gte(shows.startsAt, windowStart),
        lte(shows.startsAt, windowEnd),
      ),
    )
    .orderBy(asc(shows.startsAt))
    .limit(limit * 4);

  if (rows.length === 0) {
    rows = await db
      .select({
        id: shows.id,
        movieId: movies.id,
        movieSlug: movies.slug,
        movieTitle: movies.title,
        movieTitleMl: movies.titleMl,
        posterUrl: movies.posterUrl,
        runtimeMin: movies.runtimeMin,
        certificate: movies.certificate,
        movieRating: movies.rating,
        movieGenres: movies.genres,
        theatreId: theatres.id,
        theatreSlug: theatres.slug,
        theatreName: theatres.name,
        theatreNameMl: theatres.nameMl,
        theatreAddress: theatres.address,
        theatreAddressMl: theatres.addressMl,
        citySlug: cities.slug,
        cityName: cities.name,
        screenName: screens.name,
        startsAt: shows.startsAt,
        language: shows.language,
        format: shows.format,
        priceMax: shows.priceMax,
      })
      .from(shows)
      .innerJoin(movies, eq(shows.movieId, movies.id))
      .innerJoin(screens, eq(shows.screenId, screens.id))
      .innerJoin(theatres, eq(screens.theatreId, theatres.id))
      .innerJoin(cities, eq(theatres.cityId, cities.id))
      .where(and(inArray(theatres.id, scope.theatreIds), gte(shows.startsAt, now.toISOString())))
      .orderBy(asc(shows.startsAt))
      .limit(limit * 4);
  }

  rows.sort(
    (a, b) =>
      (scope.theatrePriority.get(a.theatreId) ?? 9) -
        (scope.theatrePriority.get(b.theatreId) ?? 9) || a.startsAt.localeCompare(b.startsAt),
  );
  rows = rows.slice(0, limit);

  const pricesByShow = await fetchPricesByShowIds(
    db,
    rows.map((r) => r.id),
  );

  return rows.map(({ priceMax, ...row }) => {
    const prices = pricesByShow.get(row.id) ?? [];
    const { minPriceInr, maxPriceInr } = getShowPriceRange(prices, priceMax);
    return { ...row, minPriceInr, maxPriceInr, prices };
  });
}

export async function getShowsInRange(
  db: ShowScoutDb,
  citySlug: string,
  startIso: string,
  endIso: string,
  limit = 300,
): Promise<ShowWithDetails[]> {
  const scope = citySlug ? await resolveCityScope(db, citySlug) : null;
  if (citySlug && (!scope || scope.theatreIds.length === 0)) return [];

  const conditions = [gte(shows.startsAt, startIso), lte(shows.startsAt, endIso)];
  if (scope) conditions.push(inArray(theatres.id, scope.theatreIds));

  const rows = await db
    .select({
      id: shows.id,
      movieId: movies.id,
      movieSlug: movies.slug,
      movieTitle: movies.title,
      movieTitleMl: movies.titleMl,
      posterUrl: movies.posterUrl,
      runtimeMin: movies.runtimeMin,
      certificate: movies.certificate,
      movieRating: movies.rating,
      movieGenres: movies.genres,
      theatreId: theatres.id,
      theatreSlug: theatres.slug,
      theatreName: theatres.name,
      theatreNameMl: theatres.nameMl,
      theatreAddress: theatres.address,
      theatreAddressMl: theatres.addressMl,
      citySlug: cities.slug,
      cityName: cities.name,
      screenName: screens.name,
      startsAt: shows.startsAt,
      language: shows.language,
      format: shows.format,
      priceMax: shows.priceMax,
    })
    .from(shows)
    .innerJoin(movies, eq(shows.movieId, movies.id))
    .innerJoin(screens, eq(shows.screenId, screens.id))
    .innerJoin(theatres, eq(screens.theatreId, theatres.id))
    .innerJoin(cities, eq(theatres.cityId, cities.id))
    .where(and(...conditions))
    .orderBy(asc(shows.startsAt))
    .limit(limit);

  const pricesByShow = await fetchPricesByShowIds(
    db,
    rows.map((r) => r.id),
  );
  return rows.map(({ priceMax, ...row }) => {
    const prices = pricesByShow.get(row.id) ?? [];
    const { minPriceInr, maxPriceInr } = getShowPriceRange(prices, priceMax);
    return { ...row, minPriceInr, maxPriceInr, prices };
  });
}

export async function getTrendingMovies(
  db: ShowScoutDb,
  citySlug: string,
  limit = 16,
): Promise<TrendingMovie[]> {
  const scope = await resolveCityScope(db, citySlug);
  if (scope.theatreIds.length === 0) return [];

  const rows = await db
    .select({
      movieId: movies.id,
      slug: movies.slug,
      title: movies.title,
      titleMl: movies.titleMl,
      posterUrl: movies.posterUrl,
      runtimeMin: movies.runtimeMin,
      certificate: movies.certificate,
      status: movies.status,
      releaseDate: movies.releaseDate,
      languages: movies.languages,
      rating: movies.rating,
      synopsis: movies.synopsis,
      showId: shows.id,
      theatreId: theatres.id,
      startsAt: shows.startsAt,
    })
    .from(shows)
    .innerJoin(movies, eq(shows.movieId, movies.id))
    .innerJoin(screens, eq(shows.screenId, screens.id))
    .innerJoin(theatres, eq(screens.theatreId, theatres.id))
    .where(
      and(inArray(theatres.id, scope.theatreIds), gte(shows.startsAt, new Date().toISOString())),
    )
    .orderBy(asc(shows.startsAt));

  if (rows.length === 0) return [];

  const pricesByShow = await fetchPricesByShowIds(
    db,
    rows.map((r) => r.showId),
  );

  const nowMs = Date.now();
  const nowClockIso = new Date(nowMs).toISOString();
  const todayEndIso = getTodayEndISTIso(nowMs);
  const nowIso = new Date(nowMs - 15 * 60_000).toISOString();
  const grouped = new Map<
    number,
    TrendingMovie & { theatreSet: Set<number>; bestPriority: number; primaryShowCount: number }
  >();

  for (const row of rows) {
    const tPri = scope.theatrePriority.get(row.theatreId) ?? 9;
    let entry = grouped.get(row.movieId);
    if (!entry) {
      entry = {
        id: row.movieId,
        slug: row.slug,
        title: row.title,
        titleMl: row.titleMl,
        posterUrl: row.posterUrl,
        runtimeMin: row.runtimeMin,
        certificate: row.certificate,
        status: row.status,
        releaseDate: row.releaseDate,
        languages: Array.isArray(row.languages) ? row.languages : [],
        rating: row.rating ?? null,
        synopsis: row.synopsis,
        showCount: 0,
        todayShowCount: 0,
        theatreCount: 0,
        minPriceInr: null,
        nextShowAt: null,
        theatreSet: new Set<number>(),
        bestPriority: tPri,
        primaryShowCount: 0,
      };
      grouped.set(row.movieId, entry);
    }

    if (tPri < entry.bestPriority) entry.bestPriority = tPri;
    if (tPri === 0) entry.primaryShowCount += 1;
    entry.showCount += 1;
    if (row.startsAt >= nowClockIso && row.startsAt <= todayEndIso) {
      entry.todayShowCount += 1;
    }
    entry.theatreSet.add(row.theatreId);
    if (!entry.nextShowAt && row.startsAt >= nowIso) {
      entry.nextShowAt = row.startsAt;
    }

    const prices = pricesByShow.get(row.showId);
    if (prices && prices.length > 0) {
      const lowest = prices[0].priceInr;
      if (entry.minPriceInr == null || lowest < entry.minPriceInr) {
        entry.minPriceInr = lowest;
      }
    }
  }

  return [...grouped.values()]
    .sort(
      (a, b) =>
        a.bestPriority - b.bestPriority ||
        b.primaryShowCount - a.primaryShowCount ||
        b.showCount - a.showCount ||
        parseRatingScore(b.rating) - parseRatingScore(a.rating) ||
        a.title.localeCompare(b.title),
    )
    .map(({ theatreSet, bestPriority: _bp, primaryShowCount: _psc, ...movie }) => ({
      ...movie,
      theatreCount: theatreSet.size,
    }))
    .slice(0, limit);
}

export async function getComingSoonMovies(
  db: ShowScoutDb,
  citySlug: string,
  limit = 5,
): Promise<TrendingMovie[]> {
  const movieRows = await db
    .select()
    .from(movies)
    .where(eq(movies.status, 'coming_soon'))
    .orderBy(asc(movies.releaseDate), asc(movies.title));

  if (movieRows.length === 0) return [];

  const scope = await resolveCityScope(db, citySlug);
  const movieIds = movieRows.map((m) => m.id);
  const nowMs = Date.now();
  const nowClockIso = new Date(nowMs).toISOString();
  const todayEndIso = getTodayEndISTIso(nowMs);

  const showRows =
    scope.cityIds.length > 0
      ? await db
          .select({
            movieId: shows.movieId,
            showId: shows.id,
            theatreId: theatres.id,
            startsAt: shows.startsAt,
          })
          .from(shows)
          .innerJoin(screens, eq(shows.screenId, screens.id))
          .innerJoin(theatres, eq(screens.theatreId, theatres.id))
          .innerJoin(cities, eq(theatres.cityId, cities.id))
          .where(
            and(
              inArray(movies.id, movieIds),
              eq(shows.movieId, movies.id),
              inArray(cities.id, scope.cityIds),
              gte(shows.startsAt, nowClockIso),
            ),
          )
          .innerJoin(movies, eq(shows.movieId, movies.id))
          .orderBy(asc(shows.startsAt))
      : [];

  const pricesByShow = await fetchPricesByShowIds(
    db,
    showRows.map((r) => r.showId),
  );

  const statsByMovie = new Map<
    number,
    {
      showCount: number;
      todayShowCount: number;
      theatreSet: Set<number>;
      minPriceInr: number | null;
      nextShowAt: string | null;
    }
  >();

  for (const r of showRows) {
    let st = statsByMovie.get(r.movieId);
    if (!st) {
      st = {
        showCount: 0,
        todayShowCount: 0,
        theatreSet: new Set(),
        minPriceInr: null,
        nextShowAt: null,
      };
      statsByMovie.set(r.movieId, st);
    }
    st.showCount += 1;
    if (r.startsAt <= todayEndIso) {
      st.todayShowCount += 1;
    }
    st.theatreSet.add(r.theatreId);
    if (!st.nextShowAt) {
      st.nextShowAt = r.startsAt;
    }
    const prices = pricesByShow.get(r.showId);
    if (prices && prices.length > 0) {
      const lowest = prices[0].priceInr;
      if (st.minPriceInr == null || lowest < st.minPriceInr) {
        st.minPriceInr = lowest;
      }
    }
  }

  return movieRows
    .map((m) => {
      const st = statsByMovie.get(m.id);
      return {
        id: m.id,
        slug: m.slug,
        title: m.title,
        titleMl: m.titleMl,
        posterUrl: m.posterUrl,
        runtimeMin: m.runtimeMin,
        certificate: m.certificate,
        status: m.status,
        releaseDate: m.releaseDate,
        languages: Array.isArray(m.languages) ? m.languages : [],
        rating: m.rating ?? null,
        synopsis: m.synopsis,
        showCount: st?.showCount ?? 0,
        todayShowCount: st?.todayShowCount ?? 0,
        theatreCount: st?.theatreSet.size ?? 0,
        minPriceInr: st?.minPriceInr ?? null,
        nextShowAt: st?.nextShowAt ?? null,
      };
    })
    .sort(
      (a, b) =>
        parseRatingScore(b.rating) - parseRatingScore(a.rating) ||
        (a.releaseDate ?? '9999-12-31').localeCompare(b.releaseDate ?? '9999-12-31') ||
        a.title.localeCompare(b.title),
    )
    .slice(0, limit);
}

export async function getMovieWithShows(
  db: ShowScoutDb,
  slug: string,
  citySlug: string,
): Promise<{
  movie: typeof movies.$inferSelect;
  shows: ShowWithDetails[];
  isDistrictScope: boolean;
  groupedByTheatre: Array<{
    theatreSlug: string;
    theatreName: string;
    theatreNameMl: string | null;
    theatreAddress: string;
    theatreAddressMl: string | null;
    priority: number;
    shows: ShowWithDetails[];
  }>;
} | null> {
  const movieRows = await db.select().from(movies).where(eq(movies.slug, slug)).limit(1);

  const movie = movieRows[0];
  if (!movie) return null;

  const scope = await resolveCityScope(db, citySlug);
  if (scope.theatreIds.length === 0) {
    return { movie, shows: [], isDistrictScope: scope.isDistrictScope, groupedByTheatre: [] };
  }

  const showRows = await db
    .select({
      id: shows.id,
      movieId: movies.id,
      movieSlug: movies.slug,
      movieTitle: movies.title,
      movieTitleMl: movies.titleMl,
      posterUrl: movies.posterUrl,
      runtimeMin: movies.runtimeMin,
      certificate: movies.certificate,
      movieRating: movies.rating,
      movieReleaseDate: movies.releaseDate,
      movieGenres: movies.genres,
      theatreId: theatres.id,
      theatreSlug: theatres.slug,
      theatreName: theatres.name,
      theatreNameMl: theatres.nameMl,
      theatreAddress: theatres.address,
      theatreAddressMl: theatres.addressMl,
      citySlug: cities.slug,
      cityName: cities.name,
      screenName: screens.name,
      startsAt: shows.startsAt,
      language: shows.language,
      format: shows.format,
      priceMax: shows.priceMax,
    })
    .from(shows)
    .innerJoin(movies, eq(shows.movieId, movies.id))
    .innerJoin(screens, eq(shows.screenId, screens.id))
    .innerJoin(theatres, eq(screens.theatreId, theatres.id))
    .innerJoin(cities, eq(theatres.cityId, cities.id))
    .where(
      and(
        eq(movies.id, movie.id),
        inArray(theatres.id, scope.theatreIds),
        gte(shows.startsAt, new Date().toISOString()),
      ),
    )
    .orderBy(asc(shows.startsAt), asc(theatres.name));

  const pricesByShow = await fetchPricesByShowIds(
    db,
    showRows.map((r) => r.id),
  );

  const detailed: ShowWithDetails[] = showRows
    .map(({ priceMax, ...row }) => {
      const prices = pricesByShow.get(row.id) ?? [];
      const { minPriceInr, maxPriceInr } = getShowPriceRange(prices, priceMax);
      return {
        ...row,
        minPriceInr,
        maxPriceInr,
        prices,
      };
    })
    .sort(
      (a, b) =>
        (scope.theatrePriority.get(a.theatreId) ?? 9) -
          (scope.theatrePriority.get(b.theatreId) ?? 9) ||
        (scope.theatreDistanceKm.get(a.theatreId) ?? 0) -
          (scope.theatreDistanceKm.get(b.theatreId) ?? 0) ||
        a.startsAt.localeCompare(b.startsAt),
    );

  const theatreMap = new Map<
    number,
    {
      theatreId: number;
      theatreSlug: string;
      theatreName: string;
      theatreNameMl: string | null;
      theatreAddress: string;
      theatreAddressMl: string | null;
      shows: ShowWithDetails[];
    }
  >();

  for (const show of detailed) {
    const existing = theatreMap.get(show.theatreId);
    if (existing) {
      existing.shows.push(show);
    } else {
      theatreMap.set(show.theatreId, {
        theatreId: show.theatreId,
        theatreSlug: show.theatreSlug,
        theatreName: show.theatreName,
        theatreNameMl: show.theatreNameMl,
        theatreAddress: show.theatreAddress,
        theatreAddressMl: show.theatreAddressMl,
        shows: [show],
      });
    }
  }

  const groupedByTheatre = [...theatreMap.values()]
    .map(({ theatreId, ...rest }) => ({
      ...rest,
      priority: scope.theatrePriority.get(theatreId) ?? 9,
    }))
    .sort(
      (a, b) =>
        a.priority - b.priority ||
        b.shows.length - a.shows.length ||
        a.theatreName.localeCompare(b.theatreName),
    );

  return {
    movie,
    shows: detailed,
    isDistrictScope: scope.isDistrictScope,
    groupedByTheatre,
  };
}

export async function getTheatresForCity(
  db: ShowScoutDb,
  citySlug: string,
): Promise<TheatreSummary[]> {
  const scope = await resolveCityScope(db, citySlug);
  if (scope.theatreIds.length === 0) return [];

  const theatreRows = await db
    .select({
      id: theatres.id,
      slug: theatres.slug,
      name: theatres.name,
      nameMl: theatres.nameMl,
      address: theatres.address,
      addressMl: theatres.addressMl,
      lat: theatres.lat,
      lng: theatres.lng,
      screensCount: theatres.screensCount,
      amenities: theatres.amenities,
      localLogoPath: theatres.localLogoPath,
      citySlug: cities.slug,
      cityName: cities.name,
      cityNameMl: cities.nameMl,
      district: cities.district,
    })
    .from(theatres)
    .innerJoin(cities, eq(theatres.cityId, cities.id))
    .where(inArray(theatres.id, scope.theatreIds))
    .orderBy(asc(theatres.name));

  if (theatreRows.length === 0) return [];

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const todayEndIso = getTodayEndISTIso(nowMs);

  const showRows = await db
    .select({
      theatreId: theatres.id,
      movieId: shows.movieId,
      format: shows.format,
      startsAt: shows.startsAt,
    })
    .from(shows)
    .innerJoin(screens, eq(shows.screenId, screens.id))
    .innerJoin(theatres, eq(screens.theatreId, theatres.id))
    .where(and(inArray(theatres.id, scope.theatreIds), gte(shows.startsAt, nowIso)));

  const stats = new Map<
    number,
    { showCount: number; todayShowCount: number; movies: Set<number>; formats: Set<string> }
  >();

  for (const row of showRows) {
    let entry = stats.get(row.theatreId);
    if (!entry) {
      entry = {
        showCount: 0,
        todayShowCount: 0,
        movies: new Set<number>(),
        formats: new Set<string>(),
      };
      stats.set(row.theatreId, entry);
    }
    entry.showCount += 1;
    if (row.startsAt <= todayEndIso) {
      entry.todayShowCount += 1;
    }
    entry.movies.add(row.movieId);
    if (row.format) entry.formats.add(row.format.split(' · ')[0]);
  }

  return theatreRows
    .map((t) => {
      const s = stats.get(t.id);
      return {
        ...t,
        amenities: formatAmenities(t.amenities),
        showCount: s?.showCount ?? 0,
        todayShowCount: s?.todayShowCount ?? 0,
        movieCount: s?.movies.size ?? 0,
        formats: s ? [...s.formats].sort() : [],
      };
    })
    .sort(
      (a, b) =>
        (scope.theatrePriority.get(a.id) ?? 9) - (scope.theatrePriority.get(b.id) ?? 9) ||
        (scope.theatreDistanceKm.get(a.id) ?? 0) - (scope.theatreDistanceKm.get(b.id) ?? 0) ||
        b.showCount - a.showCount ||
        a.name.localeCompare(b.name),
    );
}

export interface NearbyTheatreSummary extends TheatreSummary {
  distanceKm: number;
  isNearbyCrossBorder: boolean;
}

/**
 * Returns primary theatres for a city/district plus district & nearby theatres within radiusKm
 * (including cross-district venues) when browsing a specific town/sub-city.
 */
export async function getTheatresForCityPage(
  db: ShowScoutDb,
  citySlug: string,
  _radiusKm = 25,
): Promise<{
  isDistrictScope: boolean;
  primary: TheatreSummary[];
  nearby: NearbyTheatreSummary[];
}> {
  const scope = await resolveCityScope(db, citySlug);
  const all = await getTheatresForCity(db, citySlug);
  if (scope.isDistrictScope) {
    return { isDistrictScope: true, primary: all, nearby: [] };
  }

  const primary: TheatreSummary[] = [];
  const nearby: NearbyTheatreSummary[] = [];
  for (const t of all) {
    const pri = scope.theatrePriority.get(t.id) ?? 1;
    if (pri === 0) {
      primary.push(t);
    } else {
      nearby.push({
        ...t,
        distanceKm: scope.theatreDistanceKm.get(t.id) ?? 0,
        isNearbyCrossBorder: pri === 2,
      });
    }
  }
  nearby.sort(
    (a, b) =>
      (scope.theatrePriority.get(a.id) ?? 9) - (scope.theatrePriority.get(b.id) ?? 9) ||
      a.distanceKm - b.distanceKm ||
      b.showCount - a.showCount,
  );
  return { isDistrictScope: false, primary, nearby };
}

export async function getTheatreWithShows(
  db: ShowScoutDb,
  slug: string,
): Promise<{
  theatre: TheatreSummary;
  shows: ShowWithDetails[];
  groupedByMovie: Array<{
    movieSlug: string;
    movieTitle: string;
    movieTitleMl: string | null;
    posterUrl: string | null;
    certificate: string | null;
    runtimeMin: number | null;
    movieRating: string | null;
    releaseDate: string | null;
    shows: ShowWithDetails[];
  }>;
} | null> {
  const theatreRows = await db
    .select({
      id: theatres.id,
      slug: theatres.slug,
      name: theatres.name,
      nameMl: theatres.nameMl,
      address: theatres.address,
      addressMl: theatres.addressMl,
      lat: theatres.lat,
      lng: theatres.lng,
      screensCount: theatres.screensCount,
      amenities: theatres.amenities,
      localLogoPath: theatres.localLogoPath,
      citySlug: cities.slug,
      cityName: cities.name,
      cityNameMl: cities.nameMl,
      district: cities.district,
    })
    .from(theatres)
    .innerJoin(cities, eq(theatres.cityId, cities.id))
    .where(eq(theatres.slug, slug))
    .limit(1);

  const baseTheatre = theatreRows[0];
  if (!baseTheatre) return null;

  const showRows = await db
    .select({
      id: shows.id,
      movieId: movies.id,
      movieSlug: movies.slug,
      movieTitle: movies.title,
      movieTitleMl: movies.titleMl,
      posterUrl: movies.posterUrl,
      runtimeMin: movies.runtimeMin,
      certificate: movies.certificate,
      movieRating: movies.rating,
      movieReleaseDate: movies.releaseDate,
      movieGenres: movies.genres,
      theatreId: theatres.id,
      theatreSlug: theatres.slug,
      theatreName: theatres.name,
      theatreNameMl: theatres.nameMl,
      theatreAddress: theatres.address,
      theatreAddressMl: theatres.addressMl,
      citySlug: cities.slug,
      cityName: cities.name,
      screenName: screens.name,
      startsAt: shows.startsAt,
      language: shows.language,
      format: shows.format,
      priceMax: shows.priceMax,
    })
    .from(shows)
    .innerJoin(movies, eq(shows.movieId, movies.id))
    .innerJoin(screens, eq(shows.screenId, screens.id))
    .innerJoin(theatres, eq(screens.theatreId, theatres.id))
    .innerJoin(cities, eq(theatres.cityId, cities.id))
    .where(and(eq(theatres.id, baseTheatre.id), gte(shows.startsAt, new Date().toISOString())))
    .orderBy(asc(shows.startsAt), asc(movies.title));

  const pricesByShow = await fetchPricesByShowIds(
    db,
    showRows.map((r) => r.id),
  );

  const detailed: ShowWithDetails[] = showRows.map(({ priceMax, ...row }) => {
    const prices = pricesByShow.get(row.id) ?? [];
    const { minPriceInr, maxPriceInr } = getShowPriceRange(prices, priceMax);
    return {
      ...row,
      minPriceInr,
      maxPriceInr,
      prices,
    };
  });

  const formatsSet = new Set<string>();
  const movieMap = new Map<
    number,
    {
      movieSlug: string;
      movieTitle: string;
      movieTitleMl: string | null;
      posterUrl: string | null;
      certificate: string | null;
      runtimeMin: number | null;
      movieRating: string | null;
      releaseDate: string | null;
      shows: ShowWithDetails[];
    }
  >();

  for (const show of detailed) {
    if (show.format) formatsSet.add(show.format.split(' · ')[0]);
    const existing = movieMap.get(show.movieId);
    if (existing) {
      existing.shows.push(show);
    } else {
      movieMap.set(show.movieId, {
        movieSlug: show.movieSlug,
        movieTitle: show.movieTitle,
        movieTitleMl: show.movieTitleMl,
        posterUrl: show.posterUrl,
        certificate: show.certificate,
        runtimeMin: show.runtimeMin,
        movieRating: show.movieRating ?? null,
        releaseDate: show.movieReleaseDate ?? null,
        shows: [show],
      });
    }
  }

  const todayEndIso = getTodayEndISTIso();
  const todayShowCount = detailed.filter((s) => s.startsAt <= todayEndIso).length;

  return {
    theatre: {
      ...baseTheatre,
      amenities: formatAmenities(baseTheatre.amenities),
      showCount: detailed.length,
      todayShowCount,
      movieCount: movieMap.size,
      formats: [...formatsSet].sort(),
    },
    shows: detailed,
    groupedByMovie: [...movieMap.values()],
  };
}

/**
 * Returns a Kerala-wide search index covering all movies, all theatres across
 * all 14 districts, all districts, and all towns. Selecting a theatre or town
 * from another district automatically switches the active district cookie.
 */
export async function searchIndex(db: ShowScoutDb, citySlug: string): Promise<SearchDocument[]> {
  const [allMovies, allTheatres, allCities, allDistricts] = await Promise.all([
    db
      .select({
        slug: movies.slug,
        title: movies.title,
        titleMl: movies.titleMl,
        languages: movies.languages,
        certificate: movies.certificate,
        status: movies.status,
        rating: movies.rating,
      })
      .from(movies)
      .orderBy(asc(movies.title)),
    db
      .select({
        slug: theatres.slug,
        name: theatres.name,
        nameMl: theatres.nameMl,
        address: theatres.address,
        screensCount: theatres.screensCount,
        amenities: theatres.amenities,
        cityName: cities.name,
        cityNameMl: cities.nameMl,
        citySlug: cities.slug,
        district: cities.district,
      })
      .from(theatres)
      .innerJoin(cities, eq(theatres.cityId, cities.id))
      .orderBy(asc(theatres.name)),
    getAllCities(db),
    getDistrictSummaries(db),
  ]);

  const docs: SearchDocument[] = [];

  const LANG_ML: Record<string, string> = {
    Malayalam: 'മലയാളം',
    Tamil: 'തമിഴ്',
    Hindi: 'ഹിന്ദി',
    Telugu: 'തെലുങ്ക്',
    English: 'ഇംഗ്ലീഷ്',
    Kannada: 'കന്നഡ',
  };
  const DIST_ML: Record<string, string> = {
    Kasaragod: 'കാസർകോട്',
    Kannur: 'കണ്ണൂർ',
    Wayanad: 'വയനാട്',
    Kozhikode: 'കോഴിക്കോട്',
    Malappuram: 'മലപ്പുറം',
    Palakkad: 'പാലക്കാട്',
    Thrissur: 'തൃശ്ശൂർ',
    Ernakulam: 'എറണാകുളം',
    Kochi: 'കൊച്ചി',
    Idukki: 'ഇടുക്കി',
    Kottayam: 'കോട്ടയം',
    Alappuzha: 'ആലപ്പുഴ',
    Pathanamthitta: 'പത്തനംതിട്ട',
    Kollam: 'കൊല്ലം',
    Trivandrum: 'തിരുവനന്തപുരം',
    Thiruvananthapuram: 'തിരുവനന്തപുരം',
  };

  const sortedMovies = [...allMovies].sort(
    (a, b) =>
      parseRatingScore(b.rating) - parseRatingScore(a.rating) || a.title.localeCompare(b.title),
  );

  for (const m of sortedMovies) {
    const langs = Array.isArray(m.languages) ? m.languages : [];
    const langsMl = langs.map((l) => LANG_ML[l] ?? l);
    docs.push({
      id: `movie:${m.slug}`,
      kind: 'movie',
      title: m.title,
      titleMl: m.titleMl ?? m.title,
      subtitle: `${langs.join(', ')}${m.certificate ? ` · ${m.certificate}` : ''}`,
      subtitleMl: `${langsMl.join(', ')}${m.certificate ? ` · ${m.certificate}` : ''}`,
      url: `/movies/${m.slug}?city=${encodeURIComponent(citySlug)}`,
      keywords: [m.title, m.titleMl ?? '', ...langs, ...langsMl, m.status].join(' '),
      likeScore: parseRatingScore(m.rating),
    });
  }

  for (const t of allTheatres) {
    const dSlug = toDistrictSlug(t.district);
    const amenities = formatAmenities(t.amenities);
    const cityMl = t.cityNameMl ?? DIST_ML[t.cityName] ?? t.cityName;
    const distMl = DIST_ML[t.district] ?? t.district;
    docs.push({
      id: `theatre:${t.slug}`,
      kind: 'theatre',
      title: t.name,
      titleMl: t.nameMl ?? t.name,
      subtitle: `${t.cityName}, ${t.district} · ${t.screensCount} screen${t.screensCount === 1 ? '' : 's'}`,
      subtitleMl: `${cityMl}, ${distMl} · ${t.screensCount} സ്ക്രീൻ`,
      url: `/theatres/${t.slug}`,
      keywords: [
        t.name,
        t.nameMl ?? '',
        t.cityName,
        cityMl,
        t.address,
        t.district,
        distMl,
        ...amenities,
      ].join(' '),
      districtSlug: dSlug,
      citySlug: t.citySlug,
    });
  }

  for (const d of allDistricts) {
    const distMl = DIST_ML[d.name] ?? d.name;
    docs.push({
      id: `district:${d.slug}`,
      kind: 'city',
      title: `${d.name} (District)`,
      titleMl: `${distMl} (ജില്ല)`,
      subtitle: `${d.theatreCount} theatres · ${d.showCount} shows across ${d.cityCount} towns`,
      subtitleMl: `${d.theatreCount} തിയേറ്ററുകൾ · ${d.showCount} ഷോ`,
      url: `/city/${d.slug}`,
      keywords: [d.name, distMl, 'district', 'kerala', d.slug].join(' '),
      districtSlug: d.slug,
    });
  }

  for (const c of allCities) {
    const dSlug = toDistrictSlug(c.district);
    if (c.slug === dSlug) continue;
    const distMl = DIST_ML[c.district] ?? c.district;
    docs.push({
      id: `city:${c.slug}`,
      kind: 'city',
      title: c.name,
      titleMl: c.nameMl ?? c.name,
      subtitle: `${c.district} district${c.nameMl ? ` · ${c.nameMl}` : ''}`,
      subtitleMl: `${distMl} ജില്ല`,
      url: `/city/${dSlug}`,
      keywords: [c.name, c.nameMl ?? '', c.district, distMl, c.slug].join(' '),
      districtSlug: dSlug,
      citySlug: c.slug,
    });
  }

  return docs;
}

export interface NearbyTheatreItem {
  id: number;
  slug: string;
  name: string;
  nameMl: string | null;
  address: string;
  lat: number | null;
  lng: number | null;
  screensCount: number;
  amenities: string[];
  localLogoPath: string | null;
  citySlug: string;
  cityName: string;
  district: string;
  distanceKm: number;
  isNearbyCrossBorder: boolean;
}

/**
 * GPS / Near Me mode: return all theatres within radiusKm of (userLat, userLng)
 * sorted by distanceKm ASC, ignoring district boundaries.
 */
export async function getNearbyTheatresByCoords(
  db: ShowScoutDb,
  userLat: number,
  userLng: number,
  radiusKm = 25,
): Promise<NearbyTheatreItem[]> {
  const rows = await db
    .select({
      id: theatres.id,
      slug: theatres.slug,
      name: theatres.name,
      nameMl: theatres.nameMl,
      address: theatres.address,
      lat: theatres.lat,
      lng: theatres.lng,
      screensCount: theatres.screensCount,
      amenities: theatres.amenities,
      localLogoPath: theatres.localLogoPath,
      citySlug: cities.slug,
      cityName: cities.name,
      district: cities.district,
    })
    .from(theatres)
    .innerJoin(cities, eq(theatres.cityId, cities.id));

  const out: NearbyTheatreItem[] = [];
  for (const r of rows) {
    if (r.lat == null || r.lng == null) continue;
    const d = haversineKm(userLat, userLng, r.lat, r.lng);
    if (d <= radiusKm) {
      out.push({
        ...r,
        amenities: formatAmenities(r.amenities),
        distanceKm: Math.round(d * 10) / 10,
        isNearbyCrossBorder: false,
      });
    }
  }
  out.sort((a, b) => a.distanceKm - b.distanceKm);
  return out;
}

/**
 * City Picker mode: return primary theatres (primary_city_slug = citySlug) plus
 * additional theatres within radiusKm of that city even if across a district border.
 */
export async function getTheatresForCityWithNearby(
  db: ShowScoutDb,
  citySlug: string,
  radiusKm = 25,
): Promise<{ primary: NearbyTheatreItem[]; nearbyCrossBorder: NearbyTheatreItem[] }> {
  const targetRows = await db
    .select({
      id: cities.id,
      slug: cities.slug,
      district: cities.district,
      latitude: cities.latitude,
      longitude: cities.longitude,
    })
    .from(cities)
    .where(eq(cities.slug, citySlug))
    .limit(1);

  const target = targetRows[0];
  if (!target) return { primary: [], nearbyCrossBorder: [] };

  const rows = await db
    .select({
      id: theatres.id,
      slug: theatres.slug,
      name: theatres.name,
      nameMl: theatres.nameMl,
      address: theatres.address,
      lat: theatres.lat,
      lng: theatres.lng,
      screensCount: theatres.screensCount,
      amenities: theatres.amenities,
      localLogoPath: theatres.localLogoPath,
      citySlug: cities.slug,
      cityName: cities.name,
      district: cities.district,
    })
    .from(theatres)
    .innerJoin(cities, eq(theatres.cityId, cities.id));

  const primary: NearbyTheatreItem[] = [];
  const nearbyCrossBorder: NearbyTheatreItem[] = [];

  for (const r of rows) {
    const dist =
      target.latitude != null && target.longitude != null && r.lat != null && r.lng != null
        ? Math.round(haversineKm(target.latitude, target.longitude, r.lat, r.lng) * 10) / 10
        : 0;

    if (r.citySlug === target.slug) {
      primary.push({
        ...r,
        amenities: formatAmenities(r.amenities),
        distanceKm: dist,
        isNearbyCrossBorder: false,
      });
    } else if (
      target.latitude != null &&
      target.longitude != null &&
      r.lat != null &&
      r.lng != null &&
      dist <= radiusKm
    ) {
      nearbyCrossBorder.push({
        ...r,
        amenities: formatAmenities(r.amenities),
        distanceKm: dist,
        isNearbyCrossBorder: r.district !== target.district,
      });
    }
  }

  primary.sort((a, b) => a.distanceKm - b.distanceKm || a.name.localeCompare(b.name));
  nearbyCrossBorder.sort((a, b) => a.distanceKm - b.distanceKm || a.name.localeCompare(b.name));
  return { primary, nearbyCrossBorder };
}

/**
 * District Filter mode: strict WHERE cities.district = districtName.
 */
export async function getTheatresByDistrict(
  db: ShowScoutDb,
  districtSlug: string,
): Promise<NearbyTheatreItem[]> {
  const canonicalSlug = toCanonicalDistrictSlug(districtSlug);
  const allRows = await db
    .select({
      id: theatres.id,
      slug: theatres.slug,
      name: theatres.name,
      nameMl: theatres.nameMl,
      address: theatres.address,
      lat: theatres.lat,
      lng: theatres.lng,
      screensCount: theatres.screensCount,
      amenities: theatres.amenities,
      localLogoPath: theatres.localLogoPath,
      citySlug: cities.slug,
      cityName: cities.name,
      district: cities.district,
    })
    .from(theatres)
    .innerJoin(cities, eq(theatres.cityId, cities.id));

  return allRows
    .filter((r) => toDistrictSlug(r.district) === canonicalSlug)
    .map((r) => ({
      ...r,
      amenities: formatAmenities(r.amenities),
      distanceKm: 0,
      isNearbyCrossBorder: false,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
