import { nearestDistrict, resolveDistrictQuery } from './regions.js';

const placeSearchCache = new Map();

function isWithinKeralaBounds(latitude, longitude) {
  return latitude >= 8.17 && latitude <= 12.8 && longitude >= 74.86 && longitude <= 77.4;
}

export async function resolvePlaceDistrict(query, fetchImpl = globalThis.fetch) {
  const place = String(query ?? '').trim();
  if (!place) return null;
  if (typeof fetchImpl !== 'function') throw new Error('Place search is unavailable.');
  const cacheKey = place.toLowerCase();
  if (placeSearchCache.has(cacheKey)) return placeSearchCache.get(cacheKey);

  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.searchParams.set('q', `${place}, Kerala, India`);
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('addressdetails', '1');
  url.searchParams.set('countrycodes', 'in');
  url.searchParams.set('limit', '5');

  const response = await fetchImpl(url.toString(), {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`Place search failed (${response.status}).`);

  const results = await response.json();
  if (!Array.isArray(results)) throw new Error('Place search returned invalid data.');

  for (const result of results) {
    const latitude = Number(result.lat);
    const longitude = Number(result.lon);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;

    const state = String(result.address?.state ?? '').toLowerCase();
    const isKerala = state.includes('kerala')
      || (!state && isWithinKeralaBounds(latitude, longitude));
    if (!isKerala) continue;

    const address = result.address ?? {};
    const administrativeDistrict = [
      address.state_district,
      address.district,
      address.county,
    ].map(resolveDistrictQuery).find(Boolean);
    const district = administrativeDistrict ?? nearestDistrict(latitude, longitude);
    if (district) {
      const match = { district, displayName: result.display_name ?? place };
      placeSearchCache.set(cacheKey, match);
      return match;
    }
  }

  const match = results.length ? { district: null, displayName: results[0].display_name ?? place } : null;
  placeSearchCache.set(cacheKey, match);
  return match;
}
