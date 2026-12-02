import { createMemoryDb, platformIdByCode, setDbForTests } from '../src/database/index.js';
import { syncKeralaGeography } from '../src/lib/logger.js';
import { ingestShows } from '../src/services/ingest.js';
import { updateSettings } from '../src/services/settings.js';

export function freshDb() {
  const db = createMemoryDb();
  syncKeralaGeography(db);
  setDbForTests(db);
  // Tests stay hermetic: an operator's live .env must not reach the network or
  // change the demo expectations baked into these fixtures.
  updateSettings({ connectorBmsMethod: 'demo', connectorDistrictMethod: 'demo', demoMode: true }, db);
  return db;
}

/** Fictional show used across tests (no real platform data). */
export function makeShow(overrides = {}) {
  return {
    platform: 'bms',
    movieName: 'Kadal Kadha',
    movieExternalId: null,
    theatreName: 'Sree Padmanabha Cinemas',
    theatreExternalId: null,
    city: 'Thiruvananthapuram',
    district: 'Thiruvananthapuram',
    state: 'Kerala',
    language: 'Malayalam',
    format: '2D',
    showDate: '2026-12-05',
    showTime: '18:30',
    price: 200,
    seatAvailability: null,
    bookingUrl: null,
    externalShowId: null,
    ...overrides,
  };
}

export function seedShows(db, bmsShows, districtShows) {
  const bmsId = platformIdByCode('bms', db);
  const districtId = platformIdByCode('district', db);
  const bms = ingestShows(db, { platformId: bmsId, shows: bmsShows });
  const district = ingestShows(db, { platformId: districtId, shows: districtShows });
  return { bms, district };
}

export function countRows(db, table) {
  return db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count;
}
