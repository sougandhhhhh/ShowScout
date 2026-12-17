import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDateRange } from '../src/lib/tickuttan-date.ts';
import { detectIntent } from '../src/lib/tickuttan-intent.ts';

const NOW = new Date('2026-12-17T10:00:00+05:30').getTime(); // Thursday 17 Dec 2026

test('today', () => {
  const r = parseDateRange('shows today', NOW);
  assert.equal(r.startKey, '2026-12-17');
  assert.equal(r.endKey, '2026-12-17');
});

test('tomorrow', () => {
  const r = parseDateRange('shows tomorrow', NOW);
  assert.equal(r.startKey, '2026-12-18');
  assert.equal(r.endKey, '2026-12-18');
});

test('day after tomorrow', () => {
  const r = parseDateRange('day after tomorrow', NOW);
  assert.equal(r.startKey, '2026-12-19');
  assert.equal(r.endKey, '2026-12-19');
});

test('weekday friday', () => {
  const r = parseDateRange('this friday', NOW);
  assert.equal(r.startKey, '2026-12-18');
});

test('weekend', () => {
  const r = parseDateRange('this weekend', NOW);
  assert.equal(r.startKey, '2026-12-19'); // Saturday
  assert.equal(r.endKey, '2026-12-20'); // Sunday
});

test('next week capped to 7 days', () => {
  const r = parseDateRange('next week', NOW);
  assert.equal(r.endKey, '2026-12-24');
});

test('explicit date 20 Dec', () => {
  const r = parseDateRange('movies on 20 Dec', NOW);
  assert.equal(r.startKey, '2026-12-20');
  assert.equal(r.endKey, '2026-12-20');
});

test('explicit date 20/12', () => {
  const r = parseDateRange('20/12', NOW);
  assert.equal(r.startKey, '2026-12-20');
});

test('manglish naale', () => {
  const r = parseDateRange('naale', NOW);
  assert.equal(r.startKey, '2026-12-18');
});

test('7-day cap', () => {
  const r = parseDateRange('31/12', NOW);
  // beyond 7 days -> clamped to today+7
  assert.equal(r.startKey, '2026-12-24');
  assert.equal(r.endKey, '2026-12-24');
});

test('intent upcoming', () => {
  const i = detectIntent('what are some upcoming movies?');
  assert.equal(i.upcoming, true);
});

test('intent showtimes', () => {
  const i = detectIntent('cheapest show tomorrow');
  assert.equal(i.showtimes, true);
});

test('intent known movie entity', () => {
  const i = detectIntent('avengers showtimes', { movies: ['Avengers: Doomsday'] });
  assert.equal(i.showtimes, true);
});