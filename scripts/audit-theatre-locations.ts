import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  conciseTheatreName,
  findNominatimCinemaMatches,
  hasSimilarNominatimName,
  type NominatimPlace,
  type TheatreLocationRecord,
} from '../packages/providers/src/theatreLocations';

type SnapshotTheatre = Omit<TheatreLocationRecord, 'id' | 'cityName'> & {
  id: string | number;
  cityName?: string;
  city?: string;
  districtName?: string;
  slug: string;
  regionId?: string;
  mapLocationVerified?: boolean;
  locationSource?: string | null;
  locationVerificationStatus?: 'unverified' | 'needs_review' | 'verified';
  lastLocationVerifiedAt?: string | null;
  [key: string]: unknown;
};

type Snapshot = {
  theatres: SnapshotTheatre[];
  [key: string]: unknown;
};

type ReversePlace = NominatimPlace & { category?: string; type?: string };
type Cache = Record<string, unknown>;

const ROOT = process.cwd();
const DISTRICT_SNAPSHOT_PATH = path.join(ROOT, 'packages', 'providers', 'src', 'data', 'district-snapshot.json');
const KERALA_SNAPSHOT_PATH = path.join(ROOT, 'packages', 'providers', 'src', 'data', 'kerala-live-snapshot.json');
const CACHE_PATH = path.join(ROOT, '.cache', 'theatre-location-nominatim.json');
const REPORT_PATH = path.join(ROOT, '.cache', 'theatre-location-audit.json');
const NOMINATIM = 'https://nominatim.openstreetmap.org';
const USER_AGENT = 'ShowScout/0.1 location-audit (https://github.com/sougandhhhhh/ShowScout)';
const MAX_POINT_DISTANCE_METERS = 100;
const ROAD_TYPES = new Set([
  'bridleway', 'cycleway', 'footway', 'living_street', 'motorway', 'path',
  'pedestrian', 'primary', 'primary_link', 'residential', 'road', 'secondary',
  'secondary_link', 'service', 'steps', 'tertiary', 'tertiary_link', 'track',
  'trunk', 'trunk_link', 'unclassified',
]);

function option(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index < 0 ? undefined : process.argv[index + 1];
}

function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

function theatreRecord(theatre: SnapshotTheatre): TheatreLocationRecord {
  return {
    id: String(theatre.id),
    name: theatre.name,
    address: theatre.address,
    cityName: theatre.cityName ?? theatre.city ?? theatre.districtName ?? theatre.districtSlug,
    districtSlug: theatre.districtSlug,
    lat: theatre.lat,
    lng: theatre.lng,
  };
}

function validKeralaCoordinates(theatre: SnapshotTheatre): boolean {
  return Number.isFinite(theatre.lat) && theatre.lat >= 7 && theatre.lat <= 13.5 &&
    Number.isFinite(theatre.lng) && theatre.lng >= 74 && theatre.lng <= 78.5;
}

function oldLocationIsVerified(theatre: SnapshotTheatre): boolean {
  return theatre.locationVerificationStatus === 'verified' &&
    Boolean(theatre.locationSource?.trim()) &&
    Boolean(theatre.lastLocationVerifiedAt && Number.isFinite(Date.parse(theatre.lastLocationVerifiedAt))) &&
    validKeralaCoordinates(theatre);
}

function isRoad(reverse: Pick<ReversePlace, 'category' | 'type'> | null): boolean {
  return reverse?.category === 'highway' || Boolean(reverse?.type && ROAD_TYPES.has(reverse.type));
}

function requestUrl(kind: 'search' | 'reverse', theatre: SnapshotTheatre): string | null {
  const record = theatreRecord(theatre);
  if (kind === 'reverse') {
    if (!validKeralaCoordinates(theatre)) return null;
    const url = new URL(`${NOMINATIM}/reverse`);
    url.search = new URLSearchParams({
      format: 'jsonv2',
      addressdetails: '1',
      zoom: '18',
      lat: String(theatre.lat),
      lon: String(theatre.lng),
    }).toString();
    return url.toString();
  }
  const url = new URL(`${NOMINATIM}/search`);
  const localities = [...new Set([
    record.cityName,
    theatre.districtSlug.replaceAll('-', ' '),
  ].map((value) => value.trim().toLowerCase()).filter(Boolean))];
  url.search = new URLSearchParams({
    format: 'jsonv2',
    addressdetails: '1',
    countrycodes: 'in',
    limit: '5',
    q: [conciseTheatreName(record.name), ...localities, 'Kerala', 'India']
      .filter(Boolean)
      .join(', '),
  }).toString();
  return url.toString();
}

async function loadCache(): Promise<Cache> {
  try {
    return JSON.parse(await readFile(CACHE_PATH, 'utf8')) as Cache;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }
}

let lastRequestStartedAt = 0;
async function getCachedJson<T>(url: string, cache: Cache, offline: boolean): Promise<T> {
  if (Object.prototype.hasOwnProperty.call(cache, url)) return cache[url] as T;
  if (offline) throw new Error(`No cached Nominatim response for ${url}; rerun without --offline.`);

  const delay = Math.max(0, 1100 - (Date.now() - lastRequestStartedAt));
  if (delay) await new Promise((resolve) => setTimeout(resolve, delay));

  for (let attempt = 0; attempt < 2; attempt += 1) {
    lastRequestStartedAt = Date.now();
    const response = await fetch(url, {
      headers: { accept: 'application/json', 'user-agent': USER_AGENT },
    });
    if (response.ok) {
      const payload = await response.json() as T;
      cache[url] = payload;
      await mkdir(path.dirname(CACHE_PATH), { recursive: true });
      await writeFile(CACHE_PATH, `${JSON.stringify(cache, null, 2)}\n`, 'utf8');
      return payload;
    }

    if ((response.status === 429 || response.status === 503) && attempt === 0) {
      const retryAfter = Number(response.headers.get('retry-after'));
      await new Promise((resolve) => setTimeout(resolve, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 3000));
      continue;
    }
    throw new Error(`Nominatim request failed (${response.status}): ${url}`);
  }
  throw new Error(`Nominatim retry limit reached: ${url}`);
}

async function searchPlaces(theatre: SnapshotTheatre, cache: Cache, offline: boolean): Promise<NominatimPlace[]> {
  const url = requestUrl('search', theatre);
  if (!url) return [];
  return getCachedJson<NominatimPlace[]>(url, cache, offline);
}

async function reversePlace(theatre: SnapshotTheatre, cache: Cache, offline: boolean): Promise<ReversePlace | null> {
  const url = requestUrl('reverse', theatre);
  if (!url) return null;
  return getCachedJson<ReversePlace | null>(url, cache, offline);
}

function sameCoordinateKey(theatre: SnapshotTheatre): string | null {
  if (!validKeralaCoordinates(theatre)) return null;
  return `${theatre.lat.toFixed(6)},${theatre.lng.toFixed(6)}`;
}

function makeAuditRow(
  theatre: SnapshotTheatre,
  places: NominatimPlace[],
  reverse: ReversePlace | null,
) {
  const record = theatreRecord(theatre);
  const matches = findNominatimCinemaMatches(record, places);
  const similarWrongMatches = places.filter((place) =>
    hasSimilarNominatimName(record, place) &&
    !matches.some((match) => match.candidate.osm_type === place.osm_type && match.candidate.osm_id === place.osm_id),
  );
  const candidate = matches.length === 1 ? matches[0] : null;
  const issues: string[] = [];

  if (!validKeralaCoordinates(theatre)) issues.push('missing_or_invalid_coordinates');
  if (isRoad(reverse)) issues.push('road_or_approximate_point');
  if (candidate?.distanceMeters != null && candidate.distanceMeters > MAX_POINT_DISTANCE_METERS) {
    issues.push('coordinate_mismatch_over_100m');
  }
  if (matches.length > 1) issues.push('ambiguous_osm_cinema_matches');
  if (!candidate && similarWrongMatches.length) issues.push('similarly_named_wrong_or_uncertain_match');
  if (!candidate && !similarWrongMatches.length) issues.push('no_confident_osm_cinema_match');

  return {
    theatreId: theatre.id,
    name: theatre.name,
    district: theatre.districtSlug,
    current: { address: theatre.address, lat: theatre.lat, lng: theatre.lng },
    reverse: reverse ? {
      osmType: reverse.osm_type,
      osmId: reverse.osm_id,
      category: reverse.category,
      type: reverse.type,
      displayName: reverse.display_name,
    } : null,
    candidate: candidate ? {
      place: candidate.candidate,
      osmType: candidate.candidate.osm_type,
      osmId: candidate.candidate.osm_id,
      name: candidate.candidate.name ?? candidate.candidate.display_name.split(',')[0],
      category: candidate.candidate.category,
      type: candidate.candidate.type,
      displayName: candidate.candidate.display_name,
      lat: candidate.lat,
      lng: candidate.lng,
      distanceMeters: candidate.distanceMeters,
    } : null,
    ambiguousCandidates: matches.length,
    similarNames: similarWrongMatches.map((place) => ({
      osmType: place.osm_type,
      osmId: place.osm_id,
      name: place.name ?? place.display_name.split(',')[0],
      displayName: place.display_name,
    })),
    issues,
    status: candidate ? 'verified' : issues.length ? 'needs_review' : 'unverified',
  };
}

function applyAudit(snapshot: Snapshot, auditRows: ReturnType<typeof makeAuditRow>[], verifiedAt: string): void {
  const rowsById = new Map(auditRows.map((row) => [String(row.theatreId), row]));
  const theatresById = new Map(snapshot.theatres.map((theatre) => [String(theatre.id), theatre]));

  for (const [id, row] of rowsById) {
    const theatre = theatresById.get(id);
    if (!theatre) continue;

    const alreadyVerified = oldLocationIsVerified(theatre);
    if (alreadyVerified) {
      const distance = row.candidate?.distanceMeters;
      const hasMapsCrossCheck = theatre.locationSource?.includes('Google Maps') ?? false;
      const conflictingEvidence = (!hasMapsCrossCheck && isRoad(row.reverse)) ||
        (distance != null && distance > MAX_POINT_DISTANCE_METERS);
      if (conflictingEvidence) {
        theatre.locationVerificationStatus = 'needs_review';
        theatre.mapLocationVerified = false;
      }
      continue;
    }

    if (row.candidate) {
      const matchingPlace = row.candidate.place;
      theatre.lat = row.candidate.lat;
      theatre.lng = row.candidate.lng;
      theatre.locationSource = `OpenStreetMap Nominatim ${matchingPlace.osm_type}/${matchingPlace.osm_id} (amenity=cinema)`;
      theatre.locationVerificationStatus = 'verified';
      theatre.lastLocationVerifiedAt = verifiedAt;
      theatre.mapLocationVerified = true;
      continue;
    }

    theatre.locationVerificationStatus = row.issues.some((issue) =>
      issue !== 'no_confident_osm_cinema_match',
    ) ? 'needs_review' : 'unverified';
    theatre.mapLocationVerified = false;
  }
  snapshot.locationAttribution = 'Location data © OpenStreetMap contributors; original theatre addresses are preserved.';
}

async function main(): Promise<void> {
  const source = option('source') ?? 'district';
  if (!['district', 'kerala'].includes(source)) throw new Error('--source must be district or kerala.');
  const snapshotPath = source === 'kerala' ? KERALA_SNAPSHOT_PATH : DISTRICT_SNAPSHOT_PATH;
  const rawSnapshot = JSON.parse(await readFile(snapshotPath, 'utf8')) as Snapshot;
  const cache = await loadCache();
  const offline = hasFlag('offline');
  if (offline && hasFlag('apply')) throw new Error('Refusing to apply an offline report; rerun with live Nominatim responses.');
  const requestedIds = option('theatre-id')?.split(',').map((item) => item.trim()).filter(Boolean);
  const requestedDistricts = option('districts')?.split(',').map((item) => item.trim().toLowerCase()).filter(Boolean);
  if (requestedDistricts && !requestedDistricts.length) throw new Error('The --districts option must contain at least one district slug.');
  const limitValue = option('limit');
  const max = limitValue === undefined ? Number.POSITIVE_INFINITY : Number(limitValue);
  if (!(max > 0) || (!Number.isInteger(max) && max !== Number.POSITIVE_INFINITY)) {
    throw new Error('The --limit option must be a positive whole number.');
  }
  const selected = rawSnapshot.theatres
    .filter((theatre) => !requestedIds || requestedIds.includes(String(theatre.id)))
    .filter((theatre) => !requestedDistricts || requestedDistricts.includes(theatre.districtSlug.toLowerCase()))
    .slice(0, max);
  if (!selected.length) throw new Error('No theatres matched the requested audit scope.');
  const report: ReturnType<typeof makeAuditRow>[] = [];

  for (const theatre of selected) {
    const places = await searchPlaces(theatre, cache, offline);
    const reverse = hasFlag('search-only') ? null : await reversePlace(theatre, cache, offline);
    report.push(makeAuditRow(theatre, places, reverse));
  }

  const duplicateGroups = new Map<string, SnapshotTheatre[]>();
  for (const theatre of selected) {
    const key = sameCoordinateKey(theatre);
    if (!key) continue;
    const group = duplicateGroups.get(key) ?? [];
    group.push(theatre);
    duplicateGroups.set(key, group);
  }
  for (const [coordinates, theatres] of duplicateGroups) {
    if (theatres.length < 2) continue;
    for (const theatre of theatres) {
      const row = report.find((item) => item.theatreId === theatre.id);
      if (row && !row.issues.includes('identical_coordinates_shared')) row.issues.push('identical_coordinates_shared');
    }
  }

  const reportPath = option('report') ? path.resolve(String(option('report'))) : REPORT_PATH;
  const reportPayload = {
    generatedAt: new Date().toISOString(),
    source: 'OpenStreetMap Nominatim',
    attribution: '© OpenStreetMap contributors',
    audited: report.length,
    duplicateCoordinateGroups: [...duplicateGroups.entries()]
      .filter(([, theatres]) => theatres.length > 1)
      .map(([coordinates, theatres]) => ({ coordinates, theatreIds: theatres.map((theatre) => theatre.id) })),
    issues: report,
  };
  await mkdir(path.dirname(reportPath), { recursive: true });
  await writeFile(reportPath, `${JSON.stringify(reportPayload, null, 2)}\n`, 'utf8');

  const issueCount = (issue: string) => report.filter((row) => row.issues.includes(issue)).length;
  const inaccurate = new Set(report.filter((row) =>
    row.issues.includes('coordinate_mismatch_over_100m') ||
    row.issues.includes('road_or_approximate_point'),
  ).map((row) => row.theatreId));
  console.log(JSON.stringify({
    audited: report.length,
    exactOsmMatches: report.filter((row) => row.candidate).length,
    inaccurateOrRoadPoints: inaccurate.size,
    identicalCoordinateGroups: reportPayload.duplicateCoordinateGroups.length,
    identicalCoordinateTheatres: issueCount('identical_coordinates_shared'),
    missingOrInvalidCoordinates: issueCount('missing_or_invalid_coordinates'),
    roadOrApproximatePoints: issueCount('road_or_approximate_point'),
    ambiguousMatches: issueCount('ambiguous_osm_cinema_matches'),
    similarlyNamedUncertainMatches: issueCount('similarly_named_wrong_or_uncertain_match'),
    manualReview: report.filter((row) => row.status !== 'verified').length,
    reportPath,
  }, null, 2));

  if (hasFlag('apply')) {
    applyAudit(rawSnapshot, report, new Date().toISOString());
    await writeFile(snapshotPath, `${JSON.stringify(rawSnapshot, null, 2)}\n`, 'utf8');
    console.log(`Applied verified OSM matches to ${snapshotPath}; existing verified coordinates and theatre addresses were preserved.`);
  }
}

await main();
