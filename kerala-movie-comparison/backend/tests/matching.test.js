import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { closeDb, platformIdByCode } from '../src/database/index.js';
import { ensureMovie, ensureTheatre, getOrCreateCity } from '../src/services/matching.js';
import { getSettings } from '../src/services/settings.js';
import { freshDb, countRows } from './helpers.js';

let db;

beforeEach(() => {
  db = freshDb();
});

afterEach(() => {
  closeDb();
});

const location = () => {
  const cityId = getOrCreateCity(db, { city: 'Kochi', district: 'Ernakulam' });
  const districtId = db.prepare('SELECT district_id FROM cities WHERE id = ?').get(cityId).district_id;
  return { cityId, districtId };
};

test('cities are stored per district and not duplicated', () => {
  const first = getOrCreateCity(db, { city: 'Kochi', district: 'Ernakulam' });
  const second = getOrCreateCity(db, { city: 'Kochi', district: 'Ernakulam' });
  assert.equal(first, second);
  assert.equal(countRows(db, 'cities'), 57);
});

test('identical theatre names in the same city merge with confidence 1', () => {
  const bms = platformIdByCode('bms', db);
  const district = platformIdByCode('district', db);
  const { cityId, districtId } = location();

  const a = ensureTheatre(db, bms, { name: 'Shenoys Cineplex', cityId, districtId, externalId: 'b-1' });
  const b = ensureTheatre(db, district, { name: 'shenoys  cineplex', cityId, districtId, externalId: 'd-1' });
  assert.equal(a, b);

  const alias = db.prepare("SELECT * FROM theatre_aliases WHERE platform_id = ?").get(district);
  assert.equal(alias.match_method, 'exact_name');
  assert.equal(alias.confidence, 1);
  assert.equal(alias.confirmed, 1);
});

test('uncertain fuzzy matches are suggested, never merged automatically', () => {
  const bms = platformIdByCode('bms', db);
  const district = platformIdByCode('district', db);
  const { cityId, districtId } = location();

  const original = ensureTheatre(db, bms, { name: 'PVR Lulu Mall', cityId, districtId, externalId: 'b-pvr' });
  const other = ensureTheatre(db, district, { name: 'PVR Cinemas Lulu', cityId, districtId, externalId: 'd-pvr' });

  assert.notEqual(original, other, 'uncertain match must not merge canonical theatres');
  const alias = db.prepare("SELECT * FROM theatre_aliases WHERE external_id = 'd-pvr'").get();
  assert.equal(alias.confirmed, 0);
  assert.equal(alias.suggested_theatre_id, original);
  assert.equal(alias.match_method, 'fuzzy_suggested');
  assert.ok(alias.confidence > 0.5 && alias.confidence < 1);
});

test('theatres with the same name in different cities stay separate', () => {
  const bms = platformIdByCode('bms', db);
  const kochi = location();
  const kozhikodeId = getOrCreateCity(db, { city: 'Kozhikode', district: 'Kozhikode' });
  const kozhikodeDistrict = db.prepare('SELECT district_id FROM cities WHERE id = ?').get(kozhikodeId).district_id;

  const a = ensureTheatre(db, bms, { name: 'Regal Cinema', cityId: kochi.cityId, districtId: kochi.districtId });
  const b = ensureTheatre(db, bms, { name: 'Regal Cinema', cityId: kozhikodeId, districtId: kozhikodeDistrict });
  assert.notEqual(a, b);
});

test('movie matching respects language and external ids', () => {
  const bms = platformIdByCode('bms', db);
  const district = platformIdByCode('district', db);

  const malayalam = ensureMovie(db, bms, { name: 'Kadal Kadha', language: 'Malayalam', externalId: 'm-1' });
  const sameAgain = ensureMovie(db, bms, { name: 'Kadal Kadha', language: 'Malayalam', externalId: 'm-1' });
  assert.equal(malayalam, sameAgain);

  const otherPlatform = ensureMovie(db, district, { name: 'Kadal Kadha', language: 'Malayalam', externalId: 'd-1' });
  assert.equal(otherPlatform, malayalam);

  const hindi = ensureMovie(db, district, { name: 'Kadal Kadha', language: 'Hindi', externalId: 'd-2' });
  assert.notEqual(hindi, malayalam, 'same title in another language must not merge');
});

test('external theatre ids are authoritative within a platform even after a rename', () => {
  const bms = platformIdByCode('bms', db);
  const { cityId, districtId } = location();

  const first = ensureTheatre(db, bms, { name: 'Crown Multiplex', cityId, districtId, externalId: 'b-crown' });
  const renamed = ensureTheatre(db, bms, { name: 'Crown Multiplex Kozhikode', cityId, districtId, externalId: 'b-crown' });
  assert.equal(first, renamed);
});

test('auto-merge threshold comes from settings', () => {
  const settings = getSettings(db);
  assert.equal(settings.matchingAutoMergeThreshold, 0.92);
  assert.equal(settings.matchingSuggestionThreshold, 0.55);
});
