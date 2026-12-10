import locationsJson from './data/kerala-locations.json';
import { distanceMeters } from './theatreLocations';

export type KeralaLocation = {
  location_id: string;
  canonical_name: string;
  alternative_names: string[];
  location_type: string;
  district_id: string | null;
  district_name: string | null;
  state: string;
  latitude: number;
  longitude: number;
  parent_location_id: string | null;
  pincode: string | null;
  population: number | null;
  geographic_boundary: unknown;
  source: string;
  verification_status: string;
  verification_method?: string;
  [key: string]: unknown;
};

export type ResolvedLocation = {
  location_id: string;
  canonical_name: string;
  alternative_names: string[];
  location_type: string;
  district_id: string | null;
  district_name: string | null;
  district_assignment: 'administrative' | 'nearest_district' | 'unresolved';
  state: 'Kerala';
  latitude: number;
  longitude: number;
  pincode: string | null;
  population: number | null;
  source: string;
  verification_status: string;
  display_name: string;
  score: number;
};

export type NominatimLocation = {
  osm_type: string;
  osm_id: number;
  lat: string;
  lon: string;
  name?: string;
  display_name: string;
  type?: string;
  category?: string;
  addresstype?: string;
  address?: Record<string, string>;
  namedetails?: Record<string, string>;
};

const registry = (locationsJson as { locations: KeralaLocation[] }).locations;
const districts = registry.filter((location) => location.location_type === 'DISTRICT');
const searchableLocations = registry.filter((location) =>
  Boolean(location.district_name) || location.location_type === 'DISTRICT' || location.location_type === 'STATE',
);
const exactNameIndex = new Map<string, KeralaLocation[]>();
for (const location of searchableLocations) {
  for (const name of [location.canonical_name, ...location.alternative_names]) {
    const key = normalizeLocationName(name);
    if (!key) continue;
    const entries = exactNameIndex.get(key) ?? [];
    if (!entries.some((entry) => entry.location_id === location.location_id)) entries.push(location);
    exactNameIndex.set(key, entries);
  }
}
const locationTypeScore: Record<string, number> = {
  DISTRICT: 8,
  CITY: 7,
  MUNICIPALITY: 6,
  TOWN: 6,
  VILLAGE: 5,
  SUBURB: 4,
  LOCALITY: 3,
  NEIGHBOURHOOD: 2,
  LANDMARK: 1,
  STATE: 0,
};

export function normalizeLocationName(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function nearestDistrict(latitude: number, longitude: number): KeralaLocation | null {
  if (!districts.length) return null;
  return districts.reduce((nearest, district) => {
    const currentDistance = distanceMeters(latitude, longitude, district.latitude, district.longitude);
    const nearestDistance = distanceMeters(latitude, longitude, nearest.latitude, nearest.longitude);
    return currentDistance < nearestDistance ? district : nearest;
  });
}

function districtFromAddress(address: Record<string, string> | undefined): KeralaLocation | null {
  const candidate = [
    address?.state_district,
    address?.district,
    address?.county,
  ].filter(Boolean).map((value) => normalizeLocationName(value as string));
  return districts.find((district) => {
    const names = [district.canonical_name, ...district.alternative_names]
      .map(normalizeLocationName);
    return candidate.some((name) => names.includes(name) || names.some((districtName) => name === `${districtName} district`));
  }) ?? null;
}

function locationTypeFromOsm(place: NominatimLocation, district: KeralaLocation | null): string {
  if (place.addresstype === 'state' || place.type === 'state') return 'STATE';
  if (place.addresstype === 'state_district' || place.addresstype === 'district' || place.type === 'administrative' && !district) return 'DISTRICT';
  const placeName = normalizeLocationName(place.name ?? place.display_name.split(',')[0]);
  if (district && placeName === normalizeLocationName(district.canonical_name)) return 'DISTRICT';
  if (place.type === 'city' || place.addresstype === 'city') return 'CITY';
  if (place.type === 'municipality' || place.addresstype === 'municipality') return 'MUNICIPALITY';
  if (place.type === 'town' || place.addresstype === 'town') return 'TOWN';
  if (place.type === 'village' || place.addresstype === 'village' || place.type === 'hamlet') return 'VILLAGE';
  if (place.type === 'suburb' || place.addresstype === 'suburb') return 'SUBURB';
  if (place.type === 'neighbourhood' || place.addresstype === 'neighbourhood') return 'NEIGHBOURHOOD';
  if (place.category === 'amenity' || place.category === 'tourism' || place.category === 'historic') return 'LANDMARK';
  return 'LOCALITY';
}

function scoreName(query: string, canonicalName: string, alternatives: string[], type: string): number {
  const normalizedQuery = normalizeLocationName(query);
  const canonical = normalizeLocationName(canonicalName);
  const aliases = alternatives.map(normalizeLocationName).filter(Boolean);
  const typeBoost = locationTypeScore[type] ?? 0;
  if (canonical === normalizedQuery) return 1000 + typeBoost;
  if (aliases.includes(normalizedQuery)) return 900 + typeBoost;
  if (normalizedQuery.length >= 5 && canonical.startsWith(normalizedQuery)) return 700 + typeBoost;
  if (normalizedQuery.length >= 5 && aliases.some((alias) => alias.startsWith(normalizedQuery))) return 650 + typeBoost;
  return 0;
}

function editDistance(left: string, right: string): number {
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i += 1) {
    let diagonal = previous[0];
    previous[0] = i;
    for (let j = 1; j <= right.length; j += 1) {
      const above = previous[j];
      previous[j] = Math.min(previous[j] + 1, previous[j - 1] + 1, diagonal + (left[i - 1] === right[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return previous[right.length];
}

function fuzzyScore(query: string, names: string[], type: string): number {
  const normalizedQuery = normalizeLocationName(query);
  if (normalizedQuery.length < 5) return 0;
  let bestDistance = Infinity;
  for (const name of names) {
    const normalizedName = normalizeLocationName(name);
    if (!normalizedName || Math.abs(normalizedQuery.length - normalizedName.length) > 2) continue;
    bestDistance = Math.min(bestDistance, editDistance(normalizedQuery, normalizedName));
  }
  if (bestDistance > (normalizedQuery.length >= 8 ? 2 : 1)) return 0;
  return 500 - bestDistance * 20 + (locationTypeScore[type] ?? 0);
}

function toResolvedLocation(
  location: KeralaLocation,
  score: number,
  displayName = location.canonical_name,
): ResolvedLocation {
  return {
    location_id: location.location_id,
    canonical_name: location.canonical_name,
    alternative_names: location.alternative_names,
    location_type: location.location_type,
    district_id: location.district_id,
    district_name: location.district_name,
    district_assignment: location.district_name ? 'administrative' : 'unresolved',
    state: 'Kerala',
    latitude: location.latitude,
    longitude: location.longitude,
    pincode: location.pincode,
    population: location.population,
    source: location.source,
    verification_status: location.verification_status,
    display_name: displayName,
    score,
  };
}

function remoteLocation(place: NominatimLocation, query: string): ResolvedLocation | null {
  const latitude = Number(place.lat);
  const longitude = Number(place.lon);
  if (!Number.isFinite(latitude) || latitude < 8.17 || latitude > 12.8 ||
      !Number.isFinite(longitude) || longitude < 74.86 || longitude > 77.4) return null;

  const district = districtFromAddress(place.address);
  const closestDistrict = district ?? nearestDistrict(latitude, longitude);
  const canonicalName = place.name?.trim() || place.display_name.split(',')[0].trim();
  const alternatives = Object.entries(place.namedetails ?? {})
    .filter(([key, value]) => /^(name:|alt_name|old_name|short_name|loc_name)/i.test(key) && value !== canonicalName)
    .map(([, value]) => value);
  const locationType = locationTypeFromOsm(place, district);
  const score = scoreName(query, canonicalName, alternatives, locationType);
  const fallbackScore = score || fuzzyScore(query, [canonicalName, ...alternatives], locationType);
  if (!fallbackScore) return null;
  return {
    location_id: `osm-${place.osm_type.toLowerCase()}-${place.osm_id}`,
    canonical_name: canonicalName,
    alternative_names: alternatives,
    location_type: locationType,
    district_id: district?.location_id ?? closestDistrict?.location_id ?? null,
    district_name: district?.canonical_name ?? closestDistrict?.canonical_name ?? null,
    district_assignment: district ? 'administrative' : closestDistrict ? 'nearest_district' : 'unresolved',
    state: 'Kerala',
    latitude,
    longitude,
    pincode: place.address?.postcode ?? null,
    population: null,
    source: `OpenStreetMap Nominatim ${place.osm_type}/${place.osm_id}`,
    verification_status: district ? 'source_verified' : 'needs_review',
    display_name: place.display_name,
    score: fallbackScore,
  };
}

function dedupeKey(location: ResolvedLocation): string {
  return `${normalizeLocationName(location.canonical_name)}|${normalizeLocationName(location.district_name ?? '')}`;
}

export function searchKeralaLocations(
  query: string,
  nominatimResults: NominatimLocation[] = [],
  reference?: { latitude: number; longitude: number },
): ResolvedLocation[] {
  const normalizedQuery = normalizeLocationName(query);
  if (normalizedQuery.length < 2) return [];

  const exactLocations = exactNameIndex.get(normalizedQuery) ?? [];
  const localCandidates = exactLocations.length
    ? exactLocations
    : searchableLocations;
  const localResults = localCandidates.flatMap((location) => {
    const score = scoreName(query, location.canonical_name, location.alternative_names, location.location_type) ||
      fuzzyScore(query, [location.canonical_name, ...location.alternative_names], location.location_type);
    return score ? [toResolvedLocation(location, score)] : [];
  });
  const remoteResults = nominatimResults
    .map((place) => remoteLocation(place, query))
    .filter((location): location is ResolvedLocation => Boolean(location));

  const combined = [...remoteResults, ...localResults].sort((a, b) =>
    b.score - a.score ||
    (reference
      ? distanceMeters(reference.latitude, reference.longitude, a.latitude, a.longitude) -
        distanceMeters(reference.latitude, reference.longitude, b.latitude, b.longitude)
      : 0) ||
    a.canonical_name.localeCompare(b.canonical_name) ||
    (a.district_name ?? '').localeCompare(b.district_name ?? ''),
  );
  const unique = new Map<string, ResolvedLocation>();
  for (const result of combined) {
    const key = dedupeKey(result);
    if (!unique.has(key)) unique.set(key, result);
  }
  return [...unique.values()].slice(0, 10);
}

export function getKeralaLocation(locationId: string): ResolvedLocation | null {
  const location = registry.find((entry) => entry.location_id === locationId);
  return location ? toResolvedLocation(location, 0) : null;
}

export function getNearbyKeralaLocations(latitude: number, longitude: number, radiusKm: number): Array<ResolvedLocation & { distance_km: number }> {
  return registry
    .filter((location) => location.location_type !== 'STATE')
    .map((location) => ({
      ...toResolvedLocation(location, 0),
      distance_km: distanceMeters(latitude, longitude, location.latitude, location.longitude) / 1000,
    }))
    .filter((location) => location.distance_km <= radiusKm)
    .sort((a, b) => a.distance_km - b.distance_km)
    .slice(0, 100);
}
