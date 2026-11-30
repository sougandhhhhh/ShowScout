import { describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import ingestRoute from './ingest';
import catalogRoute from './catalog';

// Minimal D1 mock for testing prepared statements
function mockD1() {
  const executed: Array<{ sql: string; bind: unknown[] }> = [];
  const results: Record<string, any[]> = {};
  return {
    prepared: {
      bind: (...args: unknown[]) => ({
        run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }),
        all: vi.fn().mockImplementation(function (this: any) {
          const key = executed[executed.length - 1]?.sql ?? '';
          return Promise.resolve({ results: results[key] ?? [] });
        }),
        first: vi.fn().mockResolvedValue(null),
      }),
      all: vi.fn(),
      first: vi.fn(),
    },
    prepare: vi.fn((sql: string) => {
      executed.push({ sql, bind: [] });
      return {
        bind: (...args: unknown[]) => {
          executed[executed.length - 1].bind = args;
          return {
            run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }),
            all: vi.fn().mockImplementation(function (this: any) {
              return Promise.resolve({ results: results[sql] ?? [] });
            }),
            first: vi.fn().mockResolvedValue(null),
          };
        },
        run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }),
        all: vi.fn().mockImplementation(function (this: any) {
          return Promise.resolve({ results: results[sql] ?? [] });
        }),
        first: vi.fn().mockResolvedValue(null),
      };
    }),
    get executed() { return executed; },
    setResults(sql: string, rows: any[]) { results[sql] = rows; },
    clear() { executed.length = 0; Object.keys(results).forEach(k => delete results[k]); },
  };
}

describe('ingest route', () => {
  const apiKey = 'test-ingestion-key-123';
  const db = mockD1();
  const env = { INGESTION_API_KEY: apiKey, DB: db };

  it('rejects requests without a valid bearer token', async () => {
    const app = new Hono().basePath('/api/v1');
    app.route('/ingest', ingestRoute);
    const res = await app.request('http://localhost/api/v1/ingest', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ city: 'Kochi', items: [], source: 'test' }),
    }, env);
    expect(res.status).toBe(401);
  });

  it('accepts a valid feed batch and returns accepted counts', async () => {
    const app = new Hono().basePath('/api/v1');
    app.route('/ingest', ingestRoute);
    const feed = {
      city: 'Kochi',
      items: [{
        city: 'Kochi',
        theatre: 'PVR Lulu Mall',
        movie: 'Rekhachithram',
        starts_at: '2026-12-01 18:30:00',
        language: 'Malayalam',
        format: '4K RGB Laser',
        screen: 'Screen 1',
        category: 'Standard',
        price: 220,
        booking_url: 'https://example.com/book',
        movie_id: 'mov-rekhachithram',
        theatre_id: 'thr-pvr-lulu',
        show_id: 'show-pvr-screen1-20261201183000',
      }],
      source: 'test-feed',
    };
    const res = await app.request('http://localhost/api/v1/ingest', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(feed),
    }, env);
    expect(res.status).toBe(200);
    const json = (await res.json() as { data: { accepted: number; skipped: number } });
    expect(json.data.accepted).toBe(1);
    expect(json.data.skipped).toBe(0);
    expect(db.executed.length).toBeGreaterThan(0);
  });

  it('skips bad rows without failing the whole batch', async () => {
    const app = new Hono().basePath('/api/v1');
    app.route('/ingest', ingestRoute);
    db.clear();
    const feed = {
      city: 'Kochi',
      items: [
        { city: 'Kochi', theatre: 'T1', movie: 'M1', starts_at: '2026-12-01 18:30:00', language: 'Malayalam', format: '2D', screen: 'S1', category: 'Standard', price: 150 },
        { city: 'Kochi', theatre: '', movie: 'M2', starts_at: '2026-12-01 18:30:00', language: 'Malayalam', format: '2D', screen: 'S1', category: 'Standard', price: 150 },
        { city: 'Kochi', theatre: 'T3', movie: 'M3', starts_at: 'not-a-time', language: 'Malayalam', format: '2D', screen: 'S1', category: 'Standard', price: 150 },
      ],
      source: 'test-feed',
    };
    const res = await app.request('http://localhost/api/v1/ingest', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(feed),
    }, env);
    expect(res.status).toBe(200);
    const json = (await res.json() as { data: { skipped: number; accepted: number } });
    expect(json.data.skipped).toBe(2);
    expect(json.data.accepted).toBe(1);
  });

  it('rejects malformed feed body', async () => {
    const app = new Hono().basePath('/api/v1');
    app.route('/ingest', ingestRoute);
    const res = await app.request('http://localhost/api/v1/ingest', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ city: 'Kochi', items: [], source: 'test' }),
    }, env);
    expect(res.status).toBe(400);
  });
});

describe('catalog route', () => {
  const env = { DB: mockD1() };

  it('lists cities', async () => {
    const app = new Hono().basePath('/api/v1');
    app.route('/catalog', catalogRoute);
    const res = await app.request('http://localhost/api/v1/catalog/cities', {}, env);
    expect(res.status).toBe(200);
    const json = (await res.json() as { data: unknown[] });
    expect(Array.isArray(json.data)).toBe(true);
  });

  it('returns empty data for unknown movie in city (mock D1 returns no rows)', async () => {
    const app = new Hono().basePath('/api/v1');
    app.route('/catalog', catalogRoute);
    const res = await app.request('http://localhost/api/v1/catalog/cities/kochi/movies/nonexistent-movie/theatres', {}, env);
    expect(res.status).toBe(200);
    const json = (await res.json() as { data: unknown[] });
    expect(Array.isArray(json.data)).toBe(true);
    expect(json.data).toHaveLength(0);
  });
});
