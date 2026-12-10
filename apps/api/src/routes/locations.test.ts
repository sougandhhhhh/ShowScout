import { afterEach, describe, expect, it, vi } from 'vitest';
import locationsRoute from './locations';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('location API', () => {
  it('resolves Pala to its Kottayam town result', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify([{
      osm_type: 'node',
      osm_id: 987654,
      name: 'Pala',
      lat: '9.7130742',
      lon: '76.6831302',
      display_name: 'Pala, Kottayam, Kerala, India',
      category: 'place',
      type: 'town',
      addresstype: 'town',
      address: { state: 'Kerala', state_district: 'Kottayam', town: 'Pala' },
    }]), { status: 200, headers: { 'content-type': 'application/json' } })));

    const response = await locationsRoute.request('/search?q=Pala');
    const payload = await response.json() as { data: Array<{ canonical_name: string; district_name: string }> };
    expect(response.status).toBe(200);
    expect(payload.data[0]).toMatchObject({ canonical_name: 'Pala', district_name: 'Kottayam' });
    const nearby = await locationsRoute.request('/osm-node-987654/theatres?radius=15');
    expect(nearby.status).toBe(200);
    expect(await nearby.json()).toMatchObject({
      location: { canonical_name: 'Pala', district_name: 'Kottayam' },
      meta: { requestedRadiusKm: 15 },
    });
  });

  it('serves gazetteer-only suggestions without contacting Nominatim', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const response = await locationsRoute.request('/search?q=Aluva&localOnly=true');
    expect(response.status).toBe(200);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('sorts verified nearby theatres by actual distance and expands the radius', async () => {
    const response = await locationsRoute.request('/theatres/nearby?lat=9.7130742&lon=76.6831302&radius=15');
    const payload = await response.json() as {
      data: Array<{ distanceKm: number; district: string; locationVerificationStatus: string }>;
      meta: { expanded: boolean; searchedRadiusKm: number };
    };
    expect(response.status).toBe(200);
    expect(payload.data.length).toBeGreaterThan(0);
    expect(payload.meta.expanded).toBe(true);
    expect(payload.meta.searchedRadiusKm).toBe(50);
    expect(payload.data.map((theatre) => theatre.distanceKm)).toEqual(
      [...payload.data.map((theatre) => theatre.distanceKm)].sort((a, b) => a - b),
    );
    expect(payload.data.every((theatre) => theatre.locationVerificationStatus === 'verified')).toBe(true);
    expect(payload.data.some((theatre) => theatre.district !== 'Kottayam')).toBe(true);
  });

  it('rejects invalid coordinates and radius parameters', async () => {
    const badCoordinates = await locationsRoute.request('/theatres/nearby?lat=91&lon=76.6');
    const badRadius = await locationsRoute.request('/theatres/nearby?lat=9.7&lon=76.6&radius=500');
    expect(badCoordinates.status).toBe(400);
    expect(badRadius.status).toBe(400);
  });

  it('refines local GeoNames locations against exact same-district OSM coordinates with safe fallback', async () => {
    const localSearch = await locationsRoute.request('/search?q=Pala&localOnly=true');
    const localPayload = await localSearch.json() as { data: Array<{ location_id: string; district_name: string }> };
    const kottayamPala = localPayload.data.find((item) => item.district_name === 'Kottayam');
    expect(kottayamPala).toBeDefined();

    // Safe fallback when Nominatim fails
    vi.stubGlobal('fetch', vi.fn(async () => new Response('upstream error', { status: 503 })));
    const fallbackRes = await locationsRoute.request(`/${kottayamPala!.location_id}/theatres?radius=50`);
    expect(fallbackRes.status).toBe(200);
    const fallbackBody = await fallbackRes.json() as { location: { source: string; district_name: string } };
    expect(fallbackBody.location.district_name).toBe('Kottayam');
    expect(fallbackBody.location.source).toContain('GeoNames');

    // Refines against exact same-district OSM match within 15 km
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify([{
      osm_type: 'node',
      osm_id: 2457001,
      name: 'Pala',
      lat: '9.7130742',
      lon: '76.6831302',
      display_name: 'Pala, Kottayam, Kerala, India',
      category: 'place',
      type: 'town',
      addresstype: 'town',
      address: { state: 'Kerala', state_district: 'Kottayam', town: 'Pala' },
    }]), { status: 200, headers: { 'content-type': 'application/json' } })));
    const refinedRes = await locationsRoute.request(`/${kottayamPala!.location_id}/theatres?radius=15`);
    expect(refinedRes.status).toBe(200);
    const refinedBody = await refinedRes.json() as { location: { source: string; latitude: number; longitude: number } };
    expect(refinedBody.location.source).toBe('GeoNames + OpenStreetMap');
    expect(refinedBody.location.latitude).toBeCloseTo(9.7130742, 5);
  });
});
