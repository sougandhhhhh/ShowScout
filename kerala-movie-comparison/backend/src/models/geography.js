import { loadKeralaConfig } from '../config/index.js';

let cache = null;

export function keralaGeography() {
  if (cache) return cache;
  const config = loadKeralaConfig();
  const normalized = (value) => String(value ?? '').trim().toLowerCase();

  const districts = new Map();
  const cityToDistrict = new Map();
  for (const district of config.districts) {
    districts.set(normalized(district.name), district.name);
    for (const city of district.cities || []) {
      if (!cityToDistrict.has(normalized(city))) cityToDistrict.set(normalized(city), district.name);
    }
  }
  cache = { state: config.state, districts, cityToDistrict };
  return cache;
}

/**
 * Resolves a feed's city/district pair against the Kerala mapping.
 * A city and a district are stored separately and never assumed equal.
 * Returns null when the location is outside Kerala - callers record an error
 * instead of storing a guessed location.
 */
export function resolveGeography({ city, district, state, sourceHub } = {}) {
  const geo = keralaGeography();
  const normalizedCity = String(city ?? '').trim();
  const normalizedDistrict = String(district ?? '').trim();
  if (!normalizedCity) return null;

  if (normalizedDistrict.toLowerCase() === 'unassigned' && sourceHub) {
    return { city: normalizedCity, district: 'unassigned', state: state || geo.state };
  }

  const knownDistrict = geo.districts.get(normalizedDistrict.toLowerCase());
  const inferredDistrict = geo.cityToDistrict.get(normalizedCity.toLowerCase());
  const districtName = knownDistrict || inferredDistrict;

  if (!districtName) return null;
  if (knownDistrict && inferredDistrict && knownDistrict !== inferredDistrict) {
    // The feed's own district wins only when both are consistent; otherwise the
    // city mapping is authoritative because feed district spellings vary.
    return { city: normalizedCity, district: inferredDistrict, state: state || geo.state };
  }
  return { city: normalizedCity, district: districtName, state: state || geo.state };
}

export function knownDistricts() {
  return [...keralaGeography().districts.values()].sort();
}
