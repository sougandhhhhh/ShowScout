import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createMemoryDb, closeDb, platformIdByCode, setDbForTests } from '../src/database/index.js';
import { syncKeralaGeography } from '../src/lib/logger.js';
import { deriveDistrict, isKeralaEvidence, nearestTheatresForDistrict } from '../src/models/keralaDistrictMap.js';
import { resolveFormatSlug } from '../src/models/formats.js';
import { PoliteHttpClient, RateLimiter, RepeatedBlockError } from '../src/lib/http.js';
import { preflightRobots } from '../src/crawlers/robots.js';
import { classifyHubPageAsKerala } from '../src/crawlers/districtHubs.js';
import { ingestShows } from '../src/services/ingest.js';
import { evaluatePublishGates } from '../src/services/report.js';

let db;

beforeEach(() => {
  db = createMemoryDb();
  syncKeralaGeography(db);
  setDbForTests(db);
});

afterEach(() => {
  closeDb();
});

test('local district mapper routes Wayanad hub Kozhikode cinemas to Kozhikode', () => {
  const perambra = deriveDistrict({
    name: 'Alankar Movies, Menhaniam, Perambra',
    address: 'Chenoli Road, Menhaniam, Perambra, Kerala 673525, India',
    lat: 11.557934,
    lng: 75.758643,
  });
  assert.equal(perambra.district, 'Kozhikode');
  assert.equal(perambra.confidence, 'address');
  assert.equal(perambra.pin, '673525');

  const mukkam = deriveDistrict({
    name: 'Abhilash Theatre, Mukkam',
    address: 'Mukkam, Kerala 673602, India',
  });
  assert.equal(mukkam.district, 'Kozhikode');
  assert.equal(mukkam.confidence, 'address');

  const kalpetta = deriveDistrict({
    name: 'Jaithra Cinemas, Madiyur, Kalpetta',
    address: 'Silver Hills, Madiyur, Kalpetta, Kerala 673123, India',
    lat: 11.61824,
    lng: 76.083862,
  });
  assert.equal(kalpetta.district, 'Wayanad');
  assert.equal(kalpetta.confidence, 'address');
});

test('local district mapper supports PIN, coordinate fallback, non-Kerala rejection and unassigned', () => {
  const byPin = deriveDistrict({ name: 'Hilltop Cinema', address: 'High Range, Kerala 685501' });
  assert.equal(byPin.district, 'Idukki');
  assert.equal(byPin.confidence, 'pin');

  const byCoords = deriveDistrict({ name: 'Hall', address: 'Kerala', lat: 9.2648, lng: 76.787 });
  assert.equal(byCoords.district, 'Pathanamthitta');
  assert.equal(byCoords.confidence, 'coordinates');

  const tnVenue = deriveDistrict({
    name: 'Sri Sakthi Cinemas, Pollachi',
    address: 'Pollachi, Tamil Nadu 642001, India',
    lat: 10.658,
    lng: 77.008,
  });
  assert.equal(tnVenue.district, 'unassigned');
  assert.equal(tnVenue.confidence, null);

  const missing = deriveDistrict({ name: 'Unknown Hall', address: '' });
  assert.equal(missing.district, 'unassigned');
  assert.equal(missing.confidence, null);

  assert.equal(isKeralaEvidence({ lat: 10.582, lng: 77.255 }), false); // Udumalpet TN
  assert.equal(isKeralaEvidence({ lat: 12.12, lng: 76.68 }), false); // Nanjangud KA
  assert.equal(isKeralaEvidence({ lat: 10.276, lng: 77.162 }), true); // Marayoor Idukki
});

test('nearestTheatresForDistrict excludes same district and orders by Haversine km', () => {
  const theatres = [
    { id: '1', name: 'Alappuzha Cinema', district: 'Alappuzha', districtSlug: 'alappuzha', lat: 9.5, lng: 76.33 },
    { id: '2', name: 'TVM Cinema', district: 'Thiruvananthapuram', districtSlug: 'thiruvananthapuram', lat: 8.52, lng: 76.93 },
    { id: '3', name: 'Kottayam Cinema', district: 'Kottayam', districtSlug: 'kottayam', lat: 9.59, lng: 76.52 },
  ];
  const nearest = nearestTheatresForDistrict('kottayam', theatres, 5);
  assert.equal(nearest.length, 2);
  assert.equal(nearest[0].name, 'Alappuzha Cinema');
  assert.equal(nearest[0].district, 'Alappuzha');
});

test('hub classifier rejects border hubs whose cinemas are predominantly outside Kerala', () => {
  const anaikatti = classifyHubPageAsKerala({
    hubMeta: { lat: 11.1, lng: 76.77 },
    cinemas: [
      { address: 'Coimbatore, Tamil Nadu 641041', latitude: 11.01, longitude: 76.95 },
      { address: 'Coimbatore, Tamil Nadu 641001', latitude: 11.0, longitude: 76.96 },
      { address: 'Coimbatore, Tamil Nadu 641035', latitude: 11.05, longitude: 76.99 },
      { address: 'Mannarkkad, Kerala 678582', latitude: 10.99, longitude: 76.45 },
    ],
  });
  assert.equal(anaikatti.isKerala, false);
});

test('format lookup resolves District labels to ShowScout 12 slugs and preserves unmapped labels', () => {
  assert.equal(resolveFormatSlug('2D').formatSlug, '2k-digital');
  assert.equal(resolveFormatSlug('4DX-3D').formatSlug, '4dx');
  assert.equal(resolveFormatSlug('IMAX-2D').formatSlug, 'imax');
  assert.equal(resolveFormatSlug('4K RGB LASER').formatSlug, '4k-rgb-laser');

  const unmapped = resolveFormatSlug('ICE Immersive');
  assert.equal(unmapped.mapped, false);
  assert.equal(unmapped.formatSlug, null);
  assert.equal(unmapped.formatRaw, 'ICE Immersive');
});

test('preflightRobots rejects non-200 or blocking robots.txt and accepts valid rules', async () => {
  const bad = await preflightRobots('https://example.test', {
    fetcher: async () => new Response('', { status: 500 }),
  });
  assert.equal(bad.ok, false);

  const disallowMovies = await preflightRobots('https://example.test', {
    fetcher: async () => new Response('User-agent: *\nDisallow: /movies/\n', { status: 200 }),
  });
  assert.equal(disallowMovies.ok, false);

  const good = await preflightRobots('https://example.test', {
    fetcher: async () =>
      new Response('User-Agent: *\nAllow: /\nDisallow: /*?\nSitemap: https://cdn.district.in/sitemap/hubs.xml\n', { status: 200 }),
  });
  assert.equal(good.ok, true);
  assert.deepEqual(good.sitemaps, ['https://cdn.district.in/sitemap/hubs.xml']);
});

test('RateLimiter caps concurrency at 2 and PoliteHttpClient handles 304 conditional cache + repeated blocks', async () => {
  const limiter = new RateLimiter(0, () => Date.now(), { maxConcurrency: 10, jitterMs: 0 });
  let current = 0;
  let peak = 0;
  await Promise.all(
    Array.from({ length: 6 }, () =>
      limiter.schedule(async () => {
        current += 1;
        peak = Math.max(peak, current);
        await new Promise((r) => setTimeout(r, 15));
        current -= 1;
      }),
    ),
  );
  assert.ok(peak <= 2);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-http-cache-'));
  let calls = 0;
  const http = new PoliteHttpClient({
    cacheDir: tmpDir,
    enforceMinLiveDelay: false,
    minDelayMs: 0,
    maxRetries: 1,
    retryBaseMs: 5,
    maxConsecutiveBlocks: 2,
    fetcher: async (url, opts) => {
      calls += 1;
      if (url.includes('cached')) {
        if (opts.headers['if-none-match'] === '"v1"') {
          return { ok: false, status: 304, url, headers: new Headers(), text: async () => '' };
        }
        return new Response('cached-body', { status: 200, headers: { etag: '"v1"' } });
      }
      return new Response('blocked', { status: 403 });
    },
  });

  const first = await http.fetchText('https://example.test/cached');
  assert.equal(first.status, 200);
  assert.equal(first.text, 'cached-body');

  const second = await http.fetchText('https://example.test/cached', { skipRunMemory: true });
  assert.equal(second.status, 304);
  assert.equal(second.cached, true);
  assert.equal(second.text, 'cached-body');

  await assert.rejects(() => http.fetchText('https://example.test/b1', { skipRunMemory: true }), /Blocked response 403/);
  await assert.rejects(() => http.fetchText('https://example.test/b2', { skipRunMemory: true }), RepeatedBlockError);
  assert.ok(calls >= 4);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('ingestShows prevents duplicates on second run, respects language split, and preserves failed hub data', () => {
  const platformId = platformIdByCode('district', db);
  db.prepare("INSERT INTO collection_runs (id, platform_id, trigger, status, data_mode) VALUES (1, ?, 'manual', 'running', 'live')").run(platformId);
  db.prepare("INSERT INTO collection_runs (id, platform_id, trigger, status, data_mode) VALUES (2, ?, 'manual', 'running', 'live')").run(platformId);

  const sampleShow = (overrides = {}) => ({
    platform: 'district',
    movieName: 'Ramayana',
    rawTitle: 'Ramayana',
    releaseYear: 2026,
    movieExternalId: '176276',
    theatreName: 'PVR Lulu, Kochi',
    theatreExternalId: '1022294',
    city: 'Kochi',
    district: 'Ernakulam',
    districtConfidence: 'address',
    sourceHub: 'kochi',
    sourceUrl: 'https://www.district.in/movies/pvr-lulu-kochi-CD1022294',
    state: 'Kerala',
    language: 'Malayalam',
    format: '3D',
    formatRaw: '3D',
    formatSlug: '3d',
    showDate: '2026-12-06',
    showTime: '19:30',
    price: 250,
    currency: 'INR',
    seatAvailability: '50/100',
    bookingUrl: 'https://www.district.in/movies/pvr-lulu-kochi-CD1022294',
    externalShowId: 's1',
    fetchedAt: '2026-12-06T12:00:00Z',
    ...overrides,
  });

  ingestShows(db, {
    platformId,
    runId: 1,
    markStaleMissing: true,
    shows: [
      sampleShow({ language: 'Malayalam', externalShowId: 's1' }),
      sampleShow({ language: 'Hindi', movieExternalId: '176276', externalShowId: 's2' }),
      sampleShow({
        theatreName: 'Failed Hub Hall',
        theatreExternalId: '999',
        sourceHub: 'kozhikode',
        city: 'Kozhikode',
        district: 'Kozhikode',
        sourceUrl: 'https://www.district.in/movies/failed-hub-hall-CD999',
        bookingUrl: 'https://www.district.in/movies/failed-hub-hall-CD999',
        externalShowId: 's3',
      }),
    ],
  });

  // Two languages of same film title must remain 2 distinct movie records
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM movies').get().c, 2);
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM showtimes').get().c, 3);

  // Second run: s1 repeats, s2 disappears, s3 belongs to failed hub 'kozhikode'
  const run2 = ingestShows(db, {
    platformId,
    runId: 2,
    markStaleMissing: true,
    failedHubSlugs: ['kozhikode'],
    shows: [sampleShow({ language: 'Malayalam', externalShowId: 's1' })],
  });

  assert.equal(run2.inserted, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM showtimes').get().c, 3, 'no duplicate shows on second run');
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM theatres').get().c, 2, 'no duplicate theatres on second run');
  assert.equal(run2.markedStale, 1, 'missing non-failed-hub show s2 marked stale');
  const statuses = db.prepare('SELECT external_show_id, status FROM showtimes ORDER BY external_show_id').all();
  assert.deepEqual(statuses, [
    { external_show_id: 's1', status: 'active' },
    { external_show_id: 's2', status: 'stale' },
    { external_show_id: 's3', status: 'active' },
  ]);

  const gates = evaluatePublishGates({
    database: db,
    platformId,
    previousShowCount: 10,
    collectionResult: {
      hubResults: [{ slug: 'kochi', status: 'ok' }],
      stats: { hubsDiscovered: 1, cinemasListedUnique: 1, cinemasStored: 1, cinemasWarned: 0 },
      structuredWarnings: [],
      errors: [],
      unmappedFormats: [],
      unassignedDistricts: [],
      robotsPreflight: { ok: true },
    },
  });
  assert.equal(gates.passed, false);
  assert.equal(gates.gates.find((g) => g.key === 'show_count_drop_guard').passed, false);
});
