import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { closeDb, platformIdByCode, createMemoryDb, setDbForTests } from '../src/database/index.js';
import { syncKeralaGeography } from '../src/lib/logger.js';
import { ingestShows } from '../src/services/ingest.js';
import { createApp } from '../src/server.js';
import { stopScheduler } from '../src/scheduler/index.js';
import { updateSettings } from '../src/services/settings.js';
import { makeShow } from './helpers.js';

let server;
let baseUrl;
let db;

function listen(app) {
  return new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
}

before(async () => {
  db = createMemoryDb();
  syncKeralaGeography(db);
  setDbForTests(db);
  updateSettings({ connectorBmsMethod: 'demo', connectorDistrictMethod: 'demo', demoMode: true }, db);

  const bms = platformIdByCode('bms', db);
  const district = platformIdByCode('district', db);
  ingestShows(db, {
    platformId: bms,
    shows: [
      makeShow({ showDate: '2026-12-05', showTime: '18:30', price: 200 }),
      makeShow({ showDate: '2026-12-05', showTime: '21:30', price: 220 }),
      makeShow({
        movieName: 'Night Shift Kochi',
        theatreName: 'Shenoys Cineplex',
        city: 'Kochi',
        district: 'Ernakulam',
        showDate: '2026-12-05',
        showTime: '22:30',
        price: 260,
      }),
    ],
  });
  ingestShows(db, {
    platformId: district,
    shows: [makeShow({ showDate: '2026-12-05', showTime: '18:30', price: 210 })],
  });

  server = await listen(createApp());
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  stopScheduler();
  server?.close();
  closeDb();
});

const get = async (path) => {
  const response = await fetch(`${baseUrl}${path}`);
  return { status: response.status, body: response.headers.get('content-type')?.includes('json') ? await response.json() : await response.text(), headers: response.headers };
};

test('health endpoint reports demo mode and scheduler', async () => {
  const { status, body } = await get('/api/health');
  assert.equal(status, 200);
  assert.equal(body.status, 'ok');
  assert.equal(body.dataMode, 'demo');
});

test('dashboard summary exposes totals and charts', async () => {
  const { status, body } = await get('/api/dashboard/summary');
  assert.equal(status, 200);
  assert.equal(body.totals.theatres, 2);
  assert.equal(body.totals.movies, 2);
  assert.equal(body.theatres.bmsOnly, 1);
  assert.equal(body.charts.platformCoverage.length, 2);
  assert.ok(body.dataNotice.includes('DEMO DATA'));
});

test('paginated movie listing returns totals and pagination metadata', async () => {
  const { status, body } = await get('/api/movies?pageSize=1&page=1&date=all');
  assert.equal(status, 200);
  assert.equal(body.items.length, 1);
  assert.equal(body.pagination.pageSize, 1);
  assert.equal(body.pagination.total, 2);
  assert.equal(body.pagination.totalPages, 2);
});

test('filters are validated and rejected with a helpful message', async () => {
  const { status, body } = await get('/api/movies?pageSize=999');
  assert.equal(status, 400);
  assert.equal(body.error, 'validation_error');
  assert.match(body.message, /pageSize/i);
});

test('showtime comparison pairs identical slots only', async () => {
  const { status, body } = await get('/api/showtimes/comparison?date=all&pageSize=50');
  assert.equal(status, 200);
  assert.equal(body.counts.both, 1);
  assert.ok(body.items.some((row) => row.status === 'bms_only'));
});

test('price comparison returns a summary and a comparability warning', async () => {
  const { status, body } = await get('/api/prices/comparison?date=all');
  assert.equal(status, 200);
  assert.equal(body.summary.pairs, 1);
  assert.equal(body.summary.bmsCheaper, 1);
  assert.ok(body.warnings[0].length > 20);
});

test('platform differences list exclusive records', async () => {
  const { status, body } = await get('/api/platform-differences?date=all');
  assert.equal(status, 200);
  assert.equal(body.theatres.bmsOnly.length, 1);
  assert.equal(body.movies.bmsOnly.length, 1);
});

test('collection history includes scheduler state', async () => {
  const { status, body } = await get('/api/collection/history');
  assert.equal(status, 200);
  assert.ok(Array.isArray(body.items));
  assert.ok(body.scheduler.timezone === 'Asia/Kolkata');
});

test('settings expose connectors without leaking secrets', async () => {
  const { status, body } = await get('/api/settings');
  assert.equal(status, 200);
  assert.equal(body.connectors.length, 2);
  assert.equal(JSON.stringify(body).includes('apiKeyConfigured'), true);
  assert.equal(JSON.stringify(body).includes('demo-'), false, 'no fixture paths or keys should be exposed');
});

test('CSV export respects filters and returns a download', async () => {
  const response = await fetch(`${baseUrl}/api/export/theatres?format=csv&district=Ernakulam`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/csv/);
  assert.match(response.headers.get('content-disposition'), /attachment/);
  const text = await response.text();
  assert.match(text, /Theatre,City,District/);
  assert.match(text, /Shenoys Cineplex/);
});

test('XLSX export returns a spreadsheet payload', async () => {
  const response = await fetch(`${baseUrl}/api/export/movies?format=xlsx&date=all`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /spreadsheetml/);
  const buffer = Buffer.from(await response.arrayBuffer());
  assert.equal(buffer.subarray(0, 2).toString(), 'PK');
});

test('unknown export dataset is rejected', async () => {
  const { status, body } = await get('/api/export/nope?format=csv');
  assert.equal(status, 400);
  assert.match(body.message, /Unknown dataset/);
});

test('unknown route returns a JSON 404', async () => {
  const { status, body } = await get('/api/does-not-exist');
  assert.equal(status, 404);
  assert.equal(body.error, 'not_found');
});

test('manual collection can be triggered from loopback without a key', async () => {
  const response = await fetch(`${baseUrl}/api/collection/run`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ platform: 'bms' }),
  });
  assert.equal(response.status, 202);
  const body = await response.json();
  assert.equal(body.platform, 'bms');
  assert.ok(['success', 'duplicate', 'failed', 'partial'].includes(body.status));
});

test('invalid settings writes are rejected', async () => {
  const response = await fetch(`${baseUrl}/api/settings`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ collectionIntervalHours: 99 }),
  });
  assert.equal(response.status, 400);
  const body = await response.json();
  assert.equal(body.error, 'validation_error');
});
