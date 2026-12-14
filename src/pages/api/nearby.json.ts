import { getDb } from '@db/index';
import {
  getNearbyTheatresByCoords,
  getTheatresByDistrict,
  getTheatresForCityWithNearby,
} from '@db/queries';
import { normalizeSlug } from '@lib/city';
import type { APIRoute } from 'astro';

export const GET: APIRoute = async ({ url }) => {
  const latParam = url.searchParams.get('lat');
  const lngParam = url.searchParams.get('lng');
  const cityParam = url.searchParams.get('city');
  const districtParam = url.searchParams.get('district');
  const rawRadius = Number(url.searchParams.get('radius') || '25');
  const radiusKm = [15, 25, 40].includes(rawRadius) ? rawRadius : Math.min(60, Math.max(5, rawRadius || 25));

  try {
    const db = getDb();

    if (latParam && lngParam) {
      const lat = Number(latParam);
      const lng = Number(lngParam);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        return new Response(JSON.stringify({ error: 'Invalid lat/lng parameters.' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        });
      }
      const items = await getNearbyTheatresByCoords(db, lat, lng, radiusKm);
      return new Response(JSON.stringify({ mode: 'coords', radiusKm, theatres: items }), {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }

    if (districtParam?.trim()) {
      const items = await getTheatresByDistrict(db, normalizeSlug(districtParam));
      return new Response(JSON.stringify({ mode: 'district', district: normalizeSlug(districtParam), theatres: items }), {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }

    const citySlug = cityParam?.trim() ? normalizeSlug(cityParam) : 'kochi';
    const result = await getTheatresForCityWithNearby(db, citySlug, radiusKm);
    return new Response(JSON.stringify({ mode: 'city', city: citySlug, radiusKm, ...result }), {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  } catch (err) {
    console.error('Nearby theatres API error:', err);
    return new Response(JSON.stringify({ error: 'Unable to load nearby theatres.' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }
};
