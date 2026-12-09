import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { closeDb, platformIdByCode } from '../src/database/index.js';
import { ingestShows } from '../src/services/ingest.js';
import { collectBmsMonitor } from '../src/crawlers/bmsMonitor.js';
import { freshDb, makeShow } from './helpers.js';

let db;

beforeEach(() => {
  db = freshDb();
});

afterEach(() => {
  closeDb();
});

test('collectBmsMonitor fetches /api/v1/dataset with Bearer auth and normalizes shows', async () => {
  const fetchMock = async (url, init) => {
    assert.equal(url, 'http://127.0.0.1:8085/api/v1/dataset');
    assert.equal(init.headers.authorization, 'Bearer test-key-xyz');
    return new Response(
      JSON.stringify([
        {
          movie: 'Kadal Kadha',
          event_code: 'ET00999999',
          city: 'kochi',
          checked_at: '2026-12-10T09:30:00Z',
          venue_name: 'PVR: LuLu Mall, Kochi',
          venue_code: 'PVRL',
          date_code: '20261212',
          time: '07:15 PM',
          screen_attr: 'IMAX 2D',
          language: 'Malayalam • IMAX',
          categories: [
            { name: 'PRIME', price: '310', status: '3' },
            { name: 'RECLINER', price: '550', status: '1' },
          ],
          available: true,
        },
      ]),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  const res = await collectBmsMonitor({
    apiUrl: 'http://127.0.0.1:8085/',
    apiKey: 'test-key-xyz',
    maxRetries: 0,
    fetchFn: fetchMock,
  });

  assert.equal(res.errors.length, 0);
  assert.equal(res.items.length, 1);
  const item = res.items[0];
  assert.equal(item.provider, 'bookmyshow');
  assert.equal(item.sourceType, 'monitor_api');
  assert.equal(item.movieExternalId, 'ET00999999');
  assert.equal(item.theatreExternalId, 'PVRL');
  assert.equal(item.district, 'Ernakulam');
  assert.equal(item.showDate, '2026-12-12');
  assert.equal(item.showTime, '19:15');
  assert.equal(item.price, 310);
  assert.equal(item.seatAvailability, 'Available');
});

test('collectBmsMonitor stops on HTTP 403 without bypassing access controls', async () => {
  let attempts = 0;
  const res = await collectBmsMonitor({
    apiUrl: 'https://monitor.example.internal',
    maxRetries: 2,
    fetchFn: async () => {
      attempts += 1;
      return new Response('Forbidden', { status: 403 });
    },
  });
  assert.equal(attempts, 1);
  assert.equal(res.items.length, 0);
  assert.equal(res.errors.length, 1);
  assert.match(res.errors[0].message, /403/);
});

test('ingestShows writes BookMyShow provenance columns while preserving District records', () => {
  const districtId = platformIdByCode('district', db);
  const bmsId = platformIdByCode('bms', db);

  ingestShows(db, {
    platformId: districtId,
    shows: [
      makeShow({
        platform: 'district',
        movieExternalId: 'DIST-MOV-1',
        theatreExternalId: 'DIST-THR-1',
        sourceType: 'district_api',
        sourceUpdatedAt: '2026-12-10T08:00:00Z',
        price: 195,
      }),
    ],
  });

  ingestShows(db, {
    platformId: bmsId,
    shows: [
      makeShow({
        platform: 'bms',
        provider: 'bookmyshow',
        sourceType: 'monitor_api',
        sourceUpdatedAt: '2026-12-10T09:15:00Z',
        movieExternalId: 'ET00411111',
        theatreExternalId: 'PVRL',
        price: 220,
      }),
    ],
  });

  const rows = db
    .prepare(
      `SELECT provider, source_type, source_updated_at, external_movie_id, external_theatre_id, price
       FROM showtimes ORDER BY price ASC`,
    )
    .all();

  assert.equal(rows.length, 2);
  assert.equal(rows[0].provider, 'district');
  assert.equal(rows[0].external_movie_id, 'DIST-MOV-1');
  assert.equal(rows[1].provider, 'bookmyshow');
  assert.equal(rows[1].source_type, 'monitor_api');
  assert.equal(rows[1].source_updated_at, '2026-12-10T09:15:00Z');
  assert.equal(rows[1].external_movie_id, 'ET00411111');
  assert.equal(rows[1].external_theatre_id, 'PVRL');
});
