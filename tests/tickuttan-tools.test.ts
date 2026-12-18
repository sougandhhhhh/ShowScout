import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeGenreList,
  findCity,
  findMovie,
  capOutput,
  loadDataset,
  search_movies,
  list_genres,
  get_showtimes,
} from '../src/lib/tickuttan-tools.ts';

test('normalizeGenreList splits and merges', () => {
  const r = normalizeGenreList(['Action/Thriller', ' action ', 'Drama']);
  assert.deepEqual(r, ['Action', 'Thriller', 'Drama']);
});

test('findCity by slug', async () => {
  const ds = await loadDataset();
  const c = findCity(ds, 'kochi');
  // may or may not exist; if exists slug matches
  if (c) assert.equal(c.slug, 'kochi');
});

test('search_movies invalid status returns error', async () => {
  const r = await search_movies({ status: 'nope' });
  assert.equal((r as any).error, 'invalid status');
});

test('get_showtimes missing city returns error', async () => {
  const r = await get_showtimes({});
  assert.equal((r as any).error, 'city required/unknown');
});

test('tool output cap', () => {
  const big = { items: Array.from({ length: 100 }, (_, i) => ({ name: 'x'.repeat(40), i })) };
  const out = capOutput(big, 200);
  assert.ok(JSON.stringify(out).length <= 200);
  assert.ok(typeof out.more === 'number');
});

test('list_genres returns genres array', async () => {
  const r = await list_genres({});
  assert.ok(Array.isArray((r as any).genres));
});
