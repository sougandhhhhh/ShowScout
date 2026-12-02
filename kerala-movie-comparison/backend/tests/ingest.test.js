import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { closeDb, platformIdByCode } from '../src/database/index.js';
import { ingestShows, hashSnapshot } from '../src/services/ingest.js';
import { freshDb, makeShow, seedShows, countRows } from './helpers.js';

let db;

beforeEach(() => {
  db = freshDb();
});

afterEach(() => {
  closeDb();
});

test('inserts showtimes and creates canonical records', () => {
  const shows = [
    makeShow(),
    makeShow({ showTime: '21:30', price: 240 }),
    makeShow({ theatreName: 'Shenoys Cineplex', city: 'Kochi', district: 'Ernakulam', price: 210 }),
  ];
  const { bms } = seedShows(db, shows, []);

  assert.equal(bms.inserted, 3);
  assert.equal(bms.failed, 0);
  assert.equal(countRows(db, 'showtimes'), 3);
  assert.equal(countRows(db, 'movies'), 1);
  assert.equal(countRows(db, 'theatres'), 2);
  assert.equal(countRows(db, 'theatre_aliases'), 2);
});

test('re-ingesting the same snapshot skips rows instead of duplicating them', () => {
  const shows = [makeShow()];
  seedShows(db, shows, []);
  const second = ingestShows(db, { platformId: platformIdByCode('bms', db), shows });

  assert.equal(second.inserted, 0);
  assert.equal(second.skipped, 1);
  assert.equal(countRows(db, 'showtimes'), 1);
});

test('duplicate rows inside one snapshot are collapsed', () => {
  const { bms } = seedShows(db, [makeShow(), makeShow()], []);
  assert.equal(bms.inserted, 1);
  assert.equal(bms.skipped, 1);
  assert.equal(countRows(db, 'showtimes'), 1);
});

test('price changes update the row and append price history', () => {
  const platformId = platformIdByCode('bms', db);
  const createRun = (id) =>
    db
      .prepare('INSERT INTO collection_runs (id, platform_id, trigger, status, data_mode) VALUES (?, ?, ?, ?, ?)')
      .run(id, platformId, 'manual', 'running', 'demo');
  createRun(1);
  createRun(2);

  ingestShows(db, { platformId, shows: [makeShow({ price: 200 })], runId: 1 });
  const second = ingestShows(db, { platformId, shows: [makeShow({ price: 240 })], runId: 2 });

  assert.equal(second.updated, 1);
  assert.equal(second.observed, 1);
  assert.equal(countRows(db, 'showtimes'), 1);
  assert.equal(countRows(db, 'price_history'), 2);
  assert.equal(db.prepare('SELECT price FROM showtimes').get().price, 240);
});

test('the same show slot with a different language or format is a separate row', () => {
  const platformId = platformIdByCode('bms', db);
  ingestShows(db, {
    platformId,
    shows: [
      makeShow({ format: '2D', language: 'Malayalam' }),
      makeShow({ format: '3D', language: 'Malayalam' }),
      makeShow({ format: '2D', language: 'English' }),
    ],
  });
  assert.equal(countRows(db, 'showtimes'), 3);
});

test('rows outside the Kerala mapping fail without aborting the batch', () => {
  const { bms } = seedShows(db, [makeShow(), makeShow({ city: 'Mumbai', district: 'Mumbai' })], []);
  assert.equal(bms.inserted, 1);
  assert.equal(bms.failed, 1);
  assert.equal(bms.errors.length, 1);
  assert.match(bms.errors[0].message, /Unknown Kerala location/);
});

test('snapshot hash is stable and sensitive to price', () => {
  const a = hashSnapshot([makeShow()]);
  const b = hashSnapshot([makeShow()]);
  const c = hashSnapshot([makeShow({ price: 201 })]);
  assert.equal(a, b);
  assert.notEqual(a, c);
});

test('both platforms can hold the same slot independently', () => {
  const { bms, district } = seedShows(db, [makeShow()], [makeShow({ price: 210 })]);
  assert.equal(bms.inserted, 1);
  assert.equal(district.inserted, 1);
  assert.equal(countRows(db, 'showtimes'), 2);
  assert.equal(countRows(db, 'movies'), 1);
  assert.equal(countRows(db, 'theatres'), 1);
});
