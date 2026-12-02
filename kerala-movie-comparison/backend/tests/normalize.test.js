import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeFormat,
  normalizeMovieName,
  normalizeName,
  normalizeTime,
  similarity,
  tokenSet,
} from '../src/lib/normalize.js';
import { resolveDateToken, expandFixtureRows } from '../src/crawlers/demoFeed.js';
import { feedItemSchema } from '../../shared/schemas/index.js';

test('movie name normalization keeps meaning while removing punctuation noise', () => {
  assert.equal(normalizeMovieName('  Kadal   Kadha! '), 'kadal kadha');
  assert.equal(normalizeMovieName('Mazhavil-Thaalam'), 'mazhavil thaalam');
  assert.equal(normalizeMovieName('The Last Show'), 'last show');
  assert.notEqual(normalizeMovieName('Kadal Kadha 2'), normalizeMovieName('Kadal Kadha'));
});

test('theatre normalization handles punctuation, ampersands and generic words', () => {
  assert.equal(normalizeName('PVR: Lulu Mall'), 'pvr lulu mall');
  assert.equal(normalizeName('Sree Devi Durga & Sons'), 'sree devi durga and sons');
  assert.deepEqual(tokenSet('Sree Padmanabha Cinemas'), ['sree', 'padmanabha']);
});

test('similarity: identical names score 1, unrelated names score low', () => {
  assert.equal(similarity('PVR Lulu Mall', 'pvr lulu mall'), 1);
  const variant = similarity('PVR Lulu Mall', 'PVR Cinemas Lulu');
  const unrelated = similarity('PVR Lulu Mall', 'Krishna Talkies');
  assert.ok(variant > unrelated, `expected variant ${variant} > unrelated ${unrelated}`);
  assert.ok(variant < 1);
  assert.ok(unrelated < 0.3);
});

test('showtime and format normalization', () => {
  assert.equal(normalizeTime('9:5'), '09:05');
  assert.equal(normalizeTime('9:05 PM'), '21:05');
  assert.equal(normalizeTime('12:00 AM'), '00:00');
  assert.equal(normalizeTime('25:00'), null);
  assert.equal(normalizeFormat('3d'), '3D');
  assert.equal(normalizeFormat('IMAX 2D'), 'IMAX');
  assert.equal(normalizeFormat(''), null);
});

test('date tokens resolve relative to Kerala today', () => {
  assert.equal(resolveDateToken('TODAY', '2026-12-02'), '2026-12-02');
  assert.equal(resolveDateToken('TODAY+2', '2026-12-02'), '2026-12-04');
  assert.equal(resolveDateToken('2026-12-31', '2026-12-02'), '2026-12-31');
  assert.equal(resolveDateToken('NOT_A_DATE', '2026-12-02'), null);
});

test('fixture expansion produces one row per date', () => {
  const rows = expandFixtureRows(
    [{ movie: 'A', theatre: 'T', city: 'Kochi', district: 'Ernakulam', dates: ['TODAY', 'TODAY+1'], showtimes: [{ time: '10:00' }] }],
    '2026-12-02',
  );
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((row) => row.date), ['2026-12-02', '2026-12-03']);
});

test('feed validation rejects unusable rows and accepts a valid one', () => {
  const valid = {
    movie: 'Kadal Kadha',
    theatre: 'Sree Padmanabha Cinemas',
    city: 'Thiruvananthapuram',
    district: 'Thiruvananthapuram',
    language: 'Malayalam',
    format: '2D',
    date: '2026-12-05',
    showtimes: [{ time: '18:30', price: 200 }],
  };
  assert.equal(feedItemSchema.safeParse(valid).success, true);

  assert.equal(feedItemSchema.safeParse({ ...valid, movie: '' }).success, false);
  assert.equal(feedItemSchema.safeParse({ ...valid, date: '05-12-2026' }).success, false);
  assert.equal(feedItemSchema.safeParse({ ...valid, showtimes: [{ time: '7pm' }] }).success, false);
  assert.equal(feedItemSchema.safeParse({ ...valid, showtimes: [] }).success, false);
  assert.equal(feedItemSchema.safeParse({ ...valid, bookingUrl: 'javascript:alert(1)' }).success, false);
});
