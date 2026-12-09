import { Hono, type Context } from 'hono';
import { hasVerifiedTheatreLocation } from '../../../../packages/shared/src/index';
import liveSnapshotJson from '../../../../packages/providers/src/data/kerala-live-snapshot.json';
import districtSnapshotJson from '../../../../packages/providers/src/data/district-snapshot.json';
import {
  getKeralaLocation,
  getNearbyKeralaLocations,
  normalizeLocationName,
  searchKeralaLocations,
  type NominatimLocation,
  type ResolvedLocation,
} from '../../../../packages/providers/src/locationIntelligence';
import { distanceMeters } from '../../../../packages/providers/src/theatreLocations';

type SnapshotShow = {
  id: string | number;
  movieId: string | number;
  showDate?: string;
  showTime?: string;
  date?: string;
  time?: string;
  startsAt?: string;
  platform?: string;
  platformName?: string;
  price?: number | null;
  priceFromPaise?: number | null;
  bookingUrl?: string | null;
  lastUpdatedAt?: string | null;
  fetchedAt?: string | null;
  source?: string;
};

type SnapshotTheatre = {
  id: string | number;
  name: string;
  slug?: string;
  address?: string | null;
  city?: string | null;
  cityName?: string | null;
  district?: string | null;
  districtName?: string | null;
  districtSlug: string;
  lat: number;
  lng: number;
  mapLocationVerified?: boolean;
  locationSource?: string | null;
  locationVerificationStatus?: string;
  lastLocationVerifiedAt?: string | null;
  formats?: string[];
  shows?: SnapshotShow[];
  lastSeen?: string | null;
  detailUrl?: string | null;
  sourceUrl?: string | null;
};

type LiveSnapshot = {
  generatedAt: string;
  districts: Array<{ name: string; slug: string }>;
  movies: Array<{ id: string | number; title: string }>;
  theatres: SnapshotTheatre[];
  showtimes: SnapshotShow[];
};

type LocationTheatre = {
  id: string;
  name: string;
  slug: string;
  address: string | null;
  city: string;
  district: string;
  districtSlug: string;
  lat: number;
  lng: number;
  locationSource: string;
  locationVerificationStatus: 'verified';
  lastLocationVerifiedAt: string;
  formats: string[];
  shows: Array<{
    id: string;
    movieId: string;
    movieTitle: string | null;
    date: string;
    time: string;
    platform: string;
    bookingUrl: string | null;
    price: number | null;
    lastUpdatedAt: string | null;
  }>;
};

type DistrictSnapshot = {
  theatres: SnapshotTheatre[];
  movies?: Array<{ id: string | number; title: string }>;
  generatedAt?: string;
};

const liveSnapshot = liveSnapshotJson as unknown as LiveSnapshot;
const districtSnapshot = districtSnapshotJson as unknown as DistrictSnapshot;
const router = new Hono();
const SEARCH_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const searchCache = new Map<string, { results: NominatimLocation[]; expiresAt: number }>();
const resolvedLocationCache = new Map<string, ResolvedLocation>();
const DEFAULT_RADII_KM = [5, 15, 30, 50];
const ALLOWED_RADII_KM = new Set([5, 10, 15, 30, 50]);
const NOMINATIM_USER_AGENT = 'ShowScout/0.1 (https://github.com/sougandhhhhh/ShowScout)';
let nominatimQueue: Promise<void> = Promise.resolve();
let lastNominatimStartedAt = 0;

function jsonError(c: Context, code: string, message: string, status: 400 | 404 | 422 | 502) {
  return c.json({ error: { code, message } }, status);
}

function validCoordinates(latitude: number, longitude: number): boolean {
  return Number.isFinite(latitude) && latitude >= 8.17 && latitude <= 12.8 &&
    Number.isFinite(longitude) && longitude >= 74.86 && longitude <= 77.4;
}

function validVerifiedLocation(theatre: SnapshotTheatre): boolean {
  return theatre.mapLocationVerified === true &&
    Boolean(theatre.locationSource?.trim()) &&
    hasVerifiedTheatreLocation({
      lat: theatre.lat,
      lng: theatre.lng,
      locationSource: theatre.locationSource,
      locationVerificationStatus: theatre.locationVerificationStatus as 'verified' | undefined,
      lastLocationVerifiedAt: theatre.lastLocationVerifiedAt,
    }) &&
    validCoordinates(theatre.lat, theatre.lng);
}

function dateInKerala(daysAhead = 0): string {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + daysAhead);
  return date.toISOString().slice(0, 10);
}

function dateParam(value: string | undefined): string | null {
  if (!value) return dateInKerala();
  if (value.toLowerCase() === 'today') return dateInKerala();
  if (value.toLowerCase() === 'tomorrow') return dateInKerala(1);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`))
    ? value
    : null;
}

function configuredRadii(): number[] {
  const raw = typeof process !== 'undefined' ? process.env.LOCATION_SEARCH_RADII_KM : undefined;
  if (!raw) return DEFAULT_RADII_KM;
  const values = raw.split(',').map((item) => Number(item.trim()));
  if (!values.length || values.some((value) => !Number.isFinite(value) || value <= 0 || value > 100)) {
    throw new Error('LOCATION_SEARCH_RADII_KM must be a comma-separated list of positive distances up to 100 km.');
  }
  return [...new Set(values)].sort((a, b) => a - b);
}

function requestedRadius(value: string | undefined): number | null {
  if (value === undefined) return 15;
  const radius = Number(value);
  return Number.isFinite(radius) && ALLOWED_RADII_KM.has(radius) ? radius : null;
}

async function requestNominatim<T>(url: URL): Promise<T> {
  const request = nominatimQueue.then(async () => {
    const delay = Math.max(0, 1_000 - (Date.now() - lastNominatimStartedAt));
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    lastNominatimStartedAt = Date.now();
    const response = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': NOMINATIM_USER_AGENT },
    });
    if (!response.ok) throw new Error(`OpenStreetMap location search failed (${response.status}).`);
    return response.json() as Promise<T>;
  });
  nominatimQueue = request.then(() => undefined, () => undefined);
  return request;
}

async function fetchNominatim(query: string): Promise<NominatimLocation[]> {
  const key = normalizeLocationName(query);
  const cached = searchCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.results;
  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.search = new URLSearchParams({
    q: `${query}, Kerala, India`,
    format: 'jsonv2',
    addressdetails: '1',
    namedetails: '1',
    countrycodes: 'in',
    limit: '10',
  }).toString();
  const payload = await requestNominatim<unknown>(url);
  if (!Array.isArray(payload)) throw new Error('OpenStreetMap location search returned invalid data.');
  const results = payload as NominatimLocation[];
  searchCache.set(key, { results, expiresAt: Date.now() + SEARCH_CACHE_TTL_MS });
  return results;
}

function rawTheatreKey(theatre: SnapshotTheatre): string {
  return `${normalizeLocationName(theatre.district ?? theatre.districtName ?? theatre.districtSlug)}|${normalizeLocationName(theatre.name)}`;
}

function normalizeShow(show: SnapshotShow, movieTitle: string | null, fallbackPlatform: string): LocationTheatre['shows'][number] {
  const fromPaise = show.priceFromPaise == null ? null : show.priceFromPaise / 100;
  return {
    id: String(show.id),
    movieId: String(show.movieId),
    movieTitle,
    date: show.showDate ?? show.date ?? show.startsAt?.slice(0, 10) ?? '',
    time: show.showTime ?? show.time ?? (show.startsAt ? new Date(show.startsAt).toISOString().slice(11, 16) : ''),
    platform: show.platformName ?? show.platform ?? show.source ?? fallbackPlatform,
    bookingUrl: show.bookingUrl ?? null,
    price: show.price == null ? fromPaise : Number(show.price),
    lastUpdatedAt: show.lastUpdatedAt ?? show.fetchedAt ?? null,
  };
}

function verifiedTheatres(): LocationTheatre[] {
  const showsByTheatreId = new Map<string, SnapshotShow[]>();
  const movieNames = new Map([
    ...liveSnapshot.movies.map((movie) => [String(movie.id), movie.title] as const),
    ...(districtSnapshot.movies ?? []).map((movie) => [String(movie.id), movie.title] as const),
  ]);
  for (const show of liveSnapshot.showtimes) {
    const key = String((show as SnapshotShow & { theatreId?: string | number }).theatreId ?? '');
    if (!key) continue;
    const shows = showsByTheatreId.get(key) ?? [];
    shows.push(show);
    showsByTheatreId.set(key, shows);
  }

  const candidates = new Map<string, LocationTheatre>();
  const conflictedKeys = new Set<string>();
  const addTheatre = (raw: SnapshotTheatre, fallbackPlatform: string, includeShowtimeRecords: boolean) => {
    if (!validVerifiedLocation(raw)) return;
    const key = rawTheatreKey(raw);
    if (conflictedKeys.has(key)) return;
    const embeddedShows = includeShowtimeRecords ? raw.shows ?? [] : [];
    const flatShows = includeShowtimeRecords ? showsByTheatreId.get(String(raw.id)) ?? [] : [];
    const normalizedShows = [...embeddedShows, ...flatShows].map((show) =>
      normalizeShow(show, movieNames.get(String(show.movieId)) ?? null, fallbackPlatform),
    );
    const theatre: LocationTheatre = {
      id: String(raw.id),
      name: raw.name,
      slug: raw.slug ?? String(raw.id),
      address: raw.address ?? null,
      city: raw.cityName ?? raw.city ?? raw.districtName ?? raw.district ?? raw.districtSlug,
      district: raw.districtName ?? raw.district ?? raw.districtSlug,
      districtSlug: raw.districtSlug,
      lat: raw.lat,
      lng: raw.lng,
      locationSource: raw.locationSource as string,
      locationVerificationStatus: 'verified',
      lastLocationVerifiedAt: raw.lastLocationVerifiedAt as string,
      formats: raw.formats ?? [],
      shows: [...new Map(normalizedShows.map((show) => [show.id, show])).values()],
    };
    const existing = candidates.get(key);
    if (!existing) {
      candidates.set(key, theatre);
      return;
    }
    if (distanceMeters(existing.lat, existing.lng, theatre.lat, theatre.lng) > 100) {
      candidates.delete(key);
      conflictedKeys.add(key);
      return;
    }
    existing.shows = [...new Map([...existing.shows, ...theatre.shows].map((show) => [show.id, show])).values()];
    existing.formats = [...new Set([...existing.formats, ...theatre.formats])];
    if (theatre.locationSource.includes('OpenStreetMap')) existing.locationSource = theatre.locationSource;
  };

  for (const theatre of liveSnapshot.theatres) addTheatre(theatre, 'BookMyShow', true);
  for (const theatre of districtSnapshot.theatres) addTheatre(theatre, 'District', true);
  return [...candidates.values()].filter((theatre) => !theatre.id.includes('|conflict'));
}

function searchTheatres(latitude: number, longitude: number, radiusKm: number, dateFilter?: string) {
  const allTheatres = verifiedTheatres();
  const relevantDates = dateFilter ? [dateFilter] : [dateInKerala(), dateInKerala(1)];
  return allTheatres.flatMap((theatre) => {
    const distanceKm = distanceMeters(latitude, longitude, theatre.lat, theatre.lng) / 1000;
    if (distanceKm > radiusKm) return [];
    const shows = theatre.shows.filter((show) => relevantDates.includes(show.date));
    return [{
      ...theatre,
      distanceKm: Number(distanceKm.toFixed(2)),
      shows,
      movies: [...new Set(shows.map((show) => show.movieTitle).filter((title): title is string => Boolean(title)))],
      platforms: [...new Set(shows.map((show) => show.platform))],
    }];
  });
}

function sortTheatres<T extends { distanceKm: number; shows: Array<{ date: string; time: string; price: number | null }> }>(
  theatres: T[],
  sort: string,
): T[] {
  const earliest = (theatre: T) => theatre.shows
    .map((show) => `${show.date}T${show.time}`)
    .filter((time) => !time.endsWith('T'))
    .sort()[0] ?? '9999';
  const lowestPrice = (theatre: T) => Math.min(
    ...theatre.shows.map((show) => show.price).filter((price): price is number => price != null),
    Number.POSITIVE_INFINITY,
  );
  return [...theatres].sort((a, b) => {
    if (sort === 'earliest') return earliest(a).localeCompare(earliest(b)) || a.distanceKm - b.distanceKm;
    if (sort === 'lowest_price') return lowestPrice(a) - lowestPrice(b) || a.distanceKm - b.distanceKm;
    return a.distanceKm - b.distanceKm;
  });
}

async function resolveLocation(locationId: string): Promise<ResolvedLocation | null> {
  const cached = resolvedLocationCache.get(locationId);
  if (cached) return cached;
  const local = getKeralaLocation(locationId);
  if (local) {
    try {
      const osmCandidates = await fetchNominatim(`${local.canonical_name}, ${local.district_name}`);
      const wantedName = normalizeLocationName(local.canonical_name);
      const refinedCandidates = searchKeralaLocations(local.canonical_name, osmCandidates);
      const osmMatch = refinedCandidates.find(
        (candidate) =>
          candidate.location_id.startsWith('osm-') &&
          candidate.district_name === local.district_name &&
          normalizeLocationName(candidate.canonical_name) === wantedName &&
          distanceMeters(local.latitude, local.longitude, candidate.latitude, candidate.longitude) <= 15_000,
      );
      if (osmMatch) {
        const refined: ResolvedLocation = {
          ...local,
          latitude: osmMatch.latitude,
          longitude: osmMatch.longitude,
          source: 'GeoNames + OpenStreetMap',
          verification_status: 'verified',
        };
        resolvedLocationCache.set(locationId, refined);
        return refined;
      }
    } catch {
      // Safe fallback to GeoNames coordinates when Nominatim is unavailable
    }
    return local;
  }
  const osmId = locationId.match(/^osm-(node|way|relation)-(\d+)$/);
  if (!osmId) return null;
  const url = new URL('https://nominatim.openstreetmap.org/lookup');
  url.search = new URLSearchParams({
    osm_ids: `${osmId[1][0].toUpperCase()}${osmId[2]}`,
    format: 'jsonv2',
    addressdetails: '1',
    namedetails: '1',
  }).toString();
  const payload = await requestNominatim<unknown>(url);
  if (!Array.isArray(payload)) throw new Error('OpenStreetMap location lookup returned invalid data.');
  const place = (payload as NominatimLocation[])[0];
  if (!place) return null;
  const query = place.name?.trim() || place.display_name.split(',')[0].trim();
  const location = searchKeralaLocations(query, [place]).find((result) => result.location_id === locationId) ?? null;
  if (location) resolvedLocationCache.set(locationId, location);
  return location;
}

router.get('/search', async (c) => {
  const query = c.req.query('q')?.trim() ?? '';
  if (query.length < 2 || query.length > 100) {
    return jsonError(c, 'VALIDATION_ERROR', 'q must contain between 2 and 100 characters.', 400);
  }
  const latitudeValue = c.req.query('lat');
  const longitudeValue = c.req.query('lon');
  if ((latitudeValue === undefined) !== (longitudeValue === undefined)) {
    return jsonError(c, 'VALIDATION_ERROR', 'lat and lon must be supplied together.', 400);
  }
  const reference = latitudeValue !== undefined && longitudeValue !== undefined
    ? { latitude: Number(latitudeValue), longitude: Number(longitudeValue) }
    : undefined;
  if (reference && !validCoordinates(reference.latitude, reference.longitude)) {
    return jsonError(c, 'VALIDATION_ERROR', 'lat and lon must be valid Kerala coordinates.', 400);
  }
  const localOnly = c.req.query('localOnly') === 'true';
  let externalResults: NominatimLocation[] = [];
  let providerError: string | null = null;
  if (!localOnly) {
    try {
      externalResults = await fetchNominatim(query);
    } catch (error) {
      providerError = error instanceof Error ? error.message : 'OpenStreetMap location search failed.';
    }
  }
  const results = searchKeralaLocations(query, externalResults, reference);
  for (const result of results) {
    if (result.location_id.startsWith('osm-')) resolvedLocationCache.set(result.location_id, result);
  }
  c.header('Cache-Control', 'public, max-age=300, s-maxage=86400, stale-while-revalidate=604800');
  return c.json({
    data: results,
    meta: {
      query,
      localOnly,
      source: externalResults.length ? 'GeoNames + OpenStreetMap Nominatim' : 'GeoNames',
      externalSearch: localOnly ? 'skipped' : providerError ? 'unavailable' : 'available',
      ...(providerError ? { providerError } : {}),
      attribution: 'GeoNames geographical database (CC BY 4.0); OpenStreetMap contributors.',
      resultCount: results.length,
    },
  });
});

router.get('/theatres/nearby', (c) => {
  const latitude = Number(c.req.query('lat'));
  const longitude = Number(c.req.query('lon'));
  const radiusKm = requestedRadius(c.req.query('radius'));
  if (!validCoordinates(latitude, longitude)) {
    return jsonError(c, 'VALIDATION_ERROR', 'lat and lon must be valid Kerala coordinates.', 400);
  }
  if (radiusKm == null) return jsonError(c, 'VALIDATION_ERROR', 'radius must be one of 5, 10, 15, 30, or 50 km.', 400);
  const sort = c.req.query('sort') ?? 'nearest';
  if (!['nearest', 'earliest', 'lowest_price'].includes(sort)) {
    return jsonError(c, 'VALIDATION_ERROR', 'sort must be nearest, earliest, or lowest_price.', 400);
  }
  const expand = c.req.query('expand') !== 'false';
  const radii = [...new Set([radiusKm, ...configuredRadii().filter((radius) => radius > radiusKm)])].sort((a, b) => a - b);
  let searchedRadiusKm = radiusKm;
  let results = searchTheatres(latitude, longitude, radiusKm);
  if (!results.length && expand) {
    for (const radius of radii) {
      if (radius <= radiusKm) continue;
      searchedRadiusKm = radius;
      results = searchTheatres(latitude, longitude, radius);
      if (results.length) break;
    }
  }
  const sorted = sortTheatres(results, sort);
  return c.json({
    data: sorted,
    meta: {
      source: 'verified theatre coordinates',
      requestedRadiusKm: radiusKm,
      searchedRadiusKm,
      expanded: searchedRadiusKm > radiusKm,
      radiusStepsKm: radii,
      resultCount: sorted.length,
      lastUpdatedAt: liveSnapshot.generatedAt,
    },
  });
});

router.get('/:locationId/nearby', async (c) => {
  let location: ResolvedLocation | null;
  try {
    location = await resolveLocation(c.req.param('locationId'));
  } catch (error) {
    return jsonError(c, 'UPSTREAM_ERROR', error instanceof Error ? error.message : 'Location provider lookup failed.', 502);
  }
  if (!location) return jsonError(c, 'NOT_FOUND', 'Location not found in the Kerala registry.', 404);
  const radiusKm = requestedRadius(c.req.query('radius'));
  if (radiusKm == null) return jsonError(c, 'VALIDATION_ERROR', 'radius must be one of 5, 10, 15, 30, or 50 km.', 400);
  const nearby = getNearbyKeralaLocations(location.latitude, location.longitude, radiusKm);
  return c.json({
    data: nearby,
    location,
    meta: { radiusKm, resultCount: nearby.length },
  });
});

router.get('/:locationId/theatres', async (c) => {
  let location: ResolvedLocation | null;
  try {
    location = await resolveLocation(c.req.param('locationId'));
  } catch (error) {
    return jsonError(c, 'UPSTREAM_ERROR', error instanceof Error ? error.message : 'Location provider lookup failed.', 502);
  }
  if (!location) return jsonError(c, 'NOT_FOUND', 'Location not found in the Kerala registry.', 404);
  const radiusKm = requestedRadius(c.req.query('radius'));
  if (radiusKm == null) return jsonError(c, 'VALIDATION_ERROR', 'radius must be one of 5, 10, 15, 30, or 50 km.', 400);
  const expand = c.req.query('expand') !== 'false';
  const sort = c.req.query('sort') ?? 'nearest';
  if (!['nearest', 'earliest', 'lowest_price'].includes(sort)) {
    return jsonError(c, 'VALIDATION_ERROR', 'sort must be nearest, earliest, or lowest_price.', 400);
  }
  const page = Number(c.req.query('page') ?? '1');
  const limit = Number(c.req.query('limit') ?? '50');
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    return jsonError(c, 'VALIDATION_ERROR', 'page must be a positive integer and limit must be between 1 and 100.', 400);
  }
  const radiusSteps = configuredRadii();
  const expansionRadii = [...new Set([radiusKm, ...radiusSteps.filter((radius) => radius > radiusKm)])].sort((a, b) => a - b);
  let searchedRadiusKm = radiusKm;
  let results = searchTheatres(location.latitude, location.longitude, radiusKm);
  if (!results.length && expand) {
    for (const radius of expansionRadii) {
      if (radius <= radiusKm) continue;
      searchedRadiusKm = radius;
      results = searchTheatres(location.latitude, location.longitude, radius);
      if (results.length) break;
    }
  }
  const sorted = sortTheatres(results, sort);
  return c.json({
    data: sorted.slice((page - 1) * limit, page * limit),
    location,
    pagination: { page, limit, total: sorted.length, hasMore: page * limit < sorted.length },
    meta: {
      source: 'verified theatre coordinates',
      requestedRadiusKm: radiusKm,
      searchedRadiusKm,
      expanded: searchedRadiusKm > radiusKm,
      radiusStepsKm: expansionRadii,
      lastUpdatedAt: liveSnapshot.generatedAt,
    },
  });
});

router.get('/:locationId/showtimes', async (c) => {
  let location: ResolvedLocation | null;
  try {
    location = await resolveLocation(c.req.param('locationId'));
  } catch (error) {
    return jsonError(c, 'UPSTREAM_ERROR', error instanceof Error ? error.message : 'Location provider lookup failed.', 502);
  }
  if (!location) return jsonError(c, 'NOT_FOUND', 'Location not found in the Kerala registry.', 404);
  const date = dateParam(c.req.query('date'));
  if (!date) return jsonError(c, 'VALIDATION_ERROR', 'date must be today, tomorrow, or YYYY-MM-DD.', 400);
  const radiusKm = requestedRadius(c.req.query('radius'));
  if (radiusKm == null) return jsonError(c, 'VALIDATION_ERROR', 'radius must be one of 5, 10, 15, 30, or 50 km.', 400);
  const radiusSteps = [...new Set([radiusKm, ...configuredRadii().filter((radius) => radius > radiusKm)])].sort((a, b) => a - b);
  let searchedRadiusKm = radiusKm;
  let theatres = searchTheatres(location.latitude, location.longitude, radiusKm, date);
  if (!theatres.length) {
    for (const radius of radiusSteps) {
      if (radius <= radiusKm) continue;
      searchedRadiusKm = radius;
      theatres = searchTheatres(location.latitude, location.longitude, radius, date);
      if (theatres.length) break;
    }
  }
  theatres = sortTheatres(theatres, 'nearest');
  return c.json({
    data: theatres.flatMap((theatre) => theatre.shows.map((show) => ({
      ...show,
      theatre: {
        id: theatre.id,
        name: theatre.name,
        city: theatre.city,
        district: theatre.district,
        distanceKm: theatre.distanceKm,
      },
    }))),
    location,
    meta: {
      date,
      radiusKm,
      searchedRadiusKm,
      expanded: searchedRadiusKm > radiusKm,
      radiusStepsKm: radiusSteps,
      source: 'verified theatre coordinates',
      lastUpdatedAt: liveSnapshot.generatedAt,
    },
  });
});

router.get('/:locationId', async (c) => {
  let location: ResolvedLocation | null;
  try {
    location = await resolveLocation(c.req.param('locationId'));
  } catch (error) {
    return jsonError(c, 'UPSTREAM_ERROR', error instanceof Error ? error.message : 'Location provider lookup failed.', 502);
  }
  if (!location) return jsonError(c, 'NOT_FOUND', 'Location not found in the Kerala registry.', 404);
  return c.json({ data: location, meta: { source: location.source, lastUpdatedAt: liveSnapshot.generatedAt } });
});

export default router;
