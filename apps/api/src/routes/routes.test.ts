import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { bodyLimit } from 'hono/body-limit';
import { streamSSE } from 'hono/streaming';
import { AlertSchema, CompareQuerySchema, CommunityReportSchema, CsvImportSchema, OperatorFeedSchema, OperatorLoginSchema, OperatorSignupSchema, TheatreClaimSchema } from '../../../packages/shared/src/index';
import type { Region } from '../../../packages/shared/src/index';
import ingestRoute from './routes/ingest';
import catalogRoute from './routes/catalog';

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
  const env = { INGESTION_API_KEY: apiKey, DB: mockD1() };

  it('rejects requests without a valid bearer token', async () => {
    const app = new Hono().basePath('/api/v1');
    app.route('/ingest', ingestRoute);
    const res = await app.request('http://localhost/api/v1/ingest', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ city: 'Kochi', items: [], source: 'test' }),
    });
    expect(res.status).toBe(401);
  });

  it('accepts a valid feed batch and returns accepted counts', async () => {
    const app = new Hono().basePath('/api/v1');
    app.route('/ingest', ingestRoute);
    const db = env.DB as any;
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
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.accepted).toBe(1);
    expect(json.data.skipped).toBe(0);
    expect(db.executed.length).toBeGreaterThan(0);
  });

  it('skips bad rows without failing the whole batch', async () => {
    const app = new Hono().basePath('/api/v1');
    app.route('/ingest', ingestRoute);
    const feed = {
      city: 'Kochi',
      items: [
        { city: 'Kochi', theatre: 'T1', movie: 'M1', starts_at: '2026-12-01 18:30:00', language: 'Malayalam', format: '2D', screen: 'S1', category: 'Standard', price: 150 },
        { city: 'Kochi', theatre: '', movie: 'M2', starts_at: '2026-12-01 18:30:00', language: 'Malayalam', format: '2D', screen: 'S1', category: 'Standard', price: 150 }, // bad: empty theatre
        { city: 'Kochi', theatre: 'T3', movie: 'M3', starts_at: 'not-a-time', language: 'Malayalam', format: '2D', screen: 'S1', category: 'Standard', price: 150 }, // bad: invalid time
      ],
      source: 'test-feed',
    };
    const res = await app.request('http://localhost/api/v1/ingest', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(feed),
    });
    expect(res.status).toBe(200);
    const json = await res.json();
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
    });
    expect(res.status).toBe(400);
  });
});

describe('catalog route', () => {
  it('lists cities', async () => {
    const app = new Hono().basePath('/api/v1');
    app.route('/catalog', catalogRoute);
    const res = await app.request('http://localhost/api/v1/catalog/cities');
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(Array.isArray(json.data)).toBe(true);
  });

  it('returns 404 for unknown movie in city', async () => {
    const app = new Hono().basePath('/api/v1');
    app.route('/catalog', catalogRoute);
    const res = await app.request('http://localhost/api/v1/catalog/cities/kochi/movies/nonexistent-movie/theatres');
    expect(res.status).toBe(404);
  });
});
