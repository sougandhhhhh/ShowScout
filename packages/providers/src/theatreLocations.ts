export type NominatimPlace = {
  osm_type: string;
  osm_id: number;
  lat: string;
  lon: string;
  name?: string;
  display_name: string;
  category?: string;
  type?: string;
  address?: Record<string, string>;
};

export type TheatreLocationRecord = {
  id: string;
  name: string;
  address: string;
  cityName: string;
  districtSlug: string;
  lat: number;
  lng: number;
};

export type TheatreLocationMatch = {
  candidate: NominatimPlace;
  lat: number;
  lng: number;
  distanceMeters: number | null;
};

const NON_DISTINCTIVE_NAME_TOKENS = new Set([
  'cinema', 'cinemas', 'theatre', 'theater', 'plex', 'multiplex',
  '4k', '3d', '2d', 'mm', 'dolby', 'atmos', 'rgb', 'laser', 'surround',
  'calicut', 'kozhikode',
]);

const CITY_ALIASES: Record<string, string[]> = {
  kozhikode: ['kozhikode', 'calicut'],
  ernakulam: ['ernakulam', 'kochi', 'cochin'],
  thiruvananthapuram: ['thiruvananthapuram', 'trivandrum'],
};

export function normalizeLocationText(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const deltaLat = radians(lat2 - lat1);
  const deltaLng = radians(lng2 - lng1);
  const a = Math.sin(deltaLat / 2) ** 2 +
    Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(deltaLng / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function distinctiveTokens(value: string): string[] {
  return [...new Set(normalizeLocationText(value)
    .split(' ')
    .filter((token) => token.length > 1 && !/^\d+$/.test(token) && !NON_DISTINCTIVE_NAME_TOKENS.has(token)))];
}

export function conciseTheatreName(value: string): string {
  return distinctiveTokens(value.split(',')[0]).join(' ');
}

export function hasSimilarNominatimName(theatre: TheatreLocationRecord, place: NominatimPlace): boolean {
  const expected = distinctiveTokens(theatre.name);
  const found = distinctiveTokens(place.name ?? place.display_name.split(',')[0]);
  return expected.some((token) => found.includes(token));
}

function placeMatchesDistrict(place: NominatimPlace, theatre: TheatreLocationRecord): boolean {
  const district = normalizeLocationText(theatre.districtSlug.replaceAll('-', ' '));
  const city = normalizeLocationText(theatre.cityName);
  const aliases = [...new Set([district, city, ...(CITY_ALIASES[district] ?? []), ...(CITY_ALIASES[city] ?? [])])];
  const searchableAddress = normalizeLocationText([
    place.display_name,
    ...Object.values(place.address ?? {}),
  ].join(' '));
  return aliases.some((alias) => alias && searchableAddress.includes(normalizeLocationText(alias)));
}

function placeMatchesName(place: NominatimPlace, theatre: TheatreLocationRecord): boolean {
  const expected = distinctiveTokens(theatre.name);
  const found = distinctiveTokens(place.name ?? place.display_name.split(',')[0]);
  if (!expected.length || !found.length) return false;
  const shared = found.filter((token) => expected.includes(token));
  const minimumShared = found.length === 1 ? 1 : Math.max(1, Math.ceil(found.length * 0.75));
  return shared.length >= minimumShared;
}

export function findNominatimCinemaMatches(
  theatre: TheatreLocationRecord,
  places: NominatimPlace[],
): TheatreLocationMatch[] {
  return places.filter((place) =>
    place.category === 'amenity' &&
    place.type === 'cinema' &&
    placeMatchesDistrict(place, theatre) &&
    placeMatchesName(place, theatre),
  ).flatMap((candidate) => {
    const lat = Number(candidate.lat);
    const lng = Number(candidate.lon);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) return [];
    const hasCurrentCoords = Number.isFinite(theatre.lat) && Number.isFinite(theatre.lng) &&
      Math.abs(theatre.lat) > 0 && Math.abs(theatre.lng) > 0;
    return [{
      candidate,
      lat,
      lng,
      distanceMeters: hasCurrentCoords ? distanceMeters(theatre.lat, theatre.lng, lat, lng) : null,
    }];
  });
}

export function matchNominatimCinema(
  theatre: TheatreLocationRecord,
  places: NominatimPlace[],
): TheatreLocationMatch | null {
  const matches = findNominatimCinemaMatches(theatre, places);
  return matches.length === 1 ? matches[0] : null;
}

export function fullAddressFromNominatim(place: NominatimPlace): string {
  const address = place.address ?? {};
  const parts = [
    address.road,
    address.neighbourhood,
    address.suburb,
    address.city ?? address.town ?? address.village,
    address.state,
    address.postcode,
    address.country,
  ].filter((part): part is string => Boolean(part?.trim()));
  return [...new Set(parts)].join(', ') || place.display_name;
}
