import { describe, expect, it } from 'vitest';
import app from './index';
import { isDefaultVisibleShow } from '../../../packages/providers/src/districtSnapshot';

describe('public API', () => {
  it('serves health and compare data', async () => {
    const health = await app.request('http://localhost/api/v1/health');
    const compare = await app.request('http://localhost/api/v1/compare?movie=rekhachithram');
    expect(health.status).toBe(200);
    expect((await compare.json() as { data: { theatres: unknown[] } }).data.theatres.length).toBeGreaterThan(0);
  });
  it('serves District coverage stats for all 14 districts and district endpoints', async () => {
    const covRes = await app.request('http://localhost/api/v1/coverage');
    expect(covRes.status).toBe(200);
    const covBody = await covRes.json() as { data: { source: string; districts: Array<{ slug: string; theatresCount: number }> } };
    expect(covBody.data.source).toBe('district');
    expect(covBody.data.districts.length).toBe(14);

    const ktmRes = await app.request('http://localhost/api/v1/districts/kottayam');
    expect(ktmRes.status).toBe(200);
    const ktmBody = await ktmRes.json() as { data: { district: string; hasListedTheatres: boolean; nearestTheatres: Array<{ district: string }> } };
    expect(ktmBody.data.district).toBe('Kottayam');
    expect(ktmBody.data.hasListedTheatres).toBe(false);
    expect(ktmBody.data.nearestTheatres.length).toBeGreaterThan(0);

    const ekmRes = await app.request('http://localhost/api/v1/districts/ernakulam');
    expect(ekmRes.status).toBe(200);
    const ekmBody = await ekmRes.json() as { data: { hasListedTheatres: boolean; theatres: unknown[] } };
    expect(ekmBody.data.hasListedTheatres).toBe(true);
    expect(ekmBody.data.theatres.length).toBeGreaterThan(0);
  });
  it('hides stale shows older than 24 hours from the default view', () => {
    const now = Date.parse('2026-12-06T12:00:00Z');
    expect(isDefaultVisibleShow({ listingStatus: 'active', status: 'selling', fetchedAt: '2026-12-01T00:00:00Z', lastUpdatedAt: '2026-12-01T00:00:00Z' }, now)).toBe(true);
    expect(isDefaultVisibleShow({ listingStatus: 'stale', status: 'stale', fetchedAt: '2026-12-06T00:00:00Z', lastUpdatedAt: '2026-12-06T00:00:00Z' }, now)).toBe(true);
    expect(isDefaultVisibleShow({ listingStatus: 'stale', status: 'stale', fetchedAt: '2026-12-05T11:00:00Z', lastUpdatedAt: '2026-12-05T11:00:00Z' }, now)).toBe(false);
  });
  it('requires operator authentication before validating feeds', async () => {
    const response = await app.request('http://localhost/api/v1/feeds/thr-1/shows', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ shows: [] }) });
    expect(response.status).toBe(401);
  });
  it('uses a pending claim and rejects unverified imports', async () => {
    const signup = await app.request('http://localhost/api/v1/operator/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'owner@example.com', password: 'strong-pass-123', theatreId: 'thr-1' }) });
    const login = await app.request('http://localhost/api/v1/operator/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'owner@example.com', password: 'strong-pass-123' }) });
    const token = (await login.json() as { data: { token: string } }).data.token;
    const csv = await app.request('http://localhost/api/v1/portal/import', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ csv: 'movie_id,starts_at,format,language,price_paise\nmov-1,2026-11-18T18:30:00Z,2D,Malayalam,18000' }) });
    expect(signup.status).toBe(201);
    expect(login.status).toBe(200);
    expect(csv.status).toBe(403);
  });
  it('returns movie detail with theatres and dates', async () => {
    const listRes = await app.request('http://localhost/api/v1/movies');
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json() as { data: Array<{ slug: string }> };
    const firstSlug = listBody.data[0]?.slug;
    expect(firstSlug).toBeTruthy();

    const detailRes = await app.request(`http://localhost/api/v1/movies/${encodeURIComponent(firstSlug)}`);
    expect(detailRes.status).toBe(200);
    const detailBody = await detailRes.json() as { data: { slug: string }; dates: string[]; theatres: Array<{ district: string }> };
    expect(detailBody.data.slug).toBe(firstSlug);
    expect(Array.isArray(detailBody.dates)).toBe(true);
    expect(Array.isArray(detailBody.theatres)).toBe(true);
  });
  it('returns validation and not-found errors', async () => {
    const invalid = await app.request('http://localhost/api/v1/compare?sort=invalid');
    const missing = await app.request('http://localhost/api/v1/compare?movie=missing-movie');
    expect(invalid.status).toBe(400);
    expect((await invalid.json() as { error: { code: string } }).error.code).toBe('VALIDATION_ERROR');
    expect(missing.status).toBe(404);
  });

  it('exposes BookMyShow Monitor admin endpoints, manual import, and cross-platform comparison', async () => {
    const statusRes = await app.request('http://localhost/api/v1/admin/bms-monitor/status');
    expect(statusRes.status).toBe(200);
    const statusBody = await statusRes.json() as { data: { districtCoverage: unknown[]; nativeKeralaCities: string[] } };
    expect(statusBody.data.districtCoverage).toHaveLength(14);
    expect(statusBody.data.nativeKeralaCities).toEqual(['Ernakulam']);

    const importRes = await app.request('http://localhost/api/v1/admin/bms-monitor/import', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        format: 'json',
        payload: [
          {
            movie: 'Rekhachithram',
            event_code: 'ET00411111',
            city: 'kochi',
            venue_name: 'PVR: LuLu Mall, Kochi',
            venue_code: 'PVRL',
            date_code: '2099-12-10',
            time: '18:30',
            screen_attr: '2D',
            language: 'Malayalam',
            categories: [{ name: 'PRIME', price: '260', status: '3' }],
          },
        ],
      }),
    });
    expect(importRes.status).toBe(202);
    const importBody = await importRes.json() as { imported: { shows: number } };
    expect(importBody.imported.shows).toBe(1);

    const compareRes = await app.request('http://localhost/api/v1/compare?movie=rekhachithram');
    expect(compareRes.status).toBe(200);
    const compareBody = await compareRes.json() as {
      data: { crossPlatform?: { providers: { bookmyshow: { source: string } }; summary: { bmsOnlySlotsCount: number; bothSlotsCount: number } } };
    };
    expect(compareBody.data.crossPlatform).toBeDefined();
    expect(compareBody.data.crossPlatform?.providers.bookmyshow.source).toBe('BookMyShow (via BMS Monitor)');
    expect(compareBody.data.crossPlatform?.summary.bmsOnlySlotsCount).toBe(1);
  });
});
