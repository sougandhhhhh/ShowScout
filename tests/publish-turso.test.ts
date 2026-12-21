import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { eq, sql } from 'drizzle-orm';
import * as schema from '../src/db/schema';
import { publishDatasetTransactional } from '../scripts/publish-turso';

function makeTempDbCopy(): { dbPath: string; dbUrl: string; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'showscout-pub-test-'));
  const dbPath = path.join(dir, 'test.db');
  fs.writeFileSync(dbPath, '');
  const dbUrl = `file:${dbPath.replace(/\\/g, '/')}`;
  return {
    dbPath,
    dbUrl,
    cleanup: () => {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {
        // Ignore transient Windows SQLite file lock on temp dir cleanup
      }
    },
  };
}

async function initSchema(client: ReturnType<typeof createClient>) {
  const stmts = [
    `CREATE TABLE IF NOT EXISTS site_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS cities (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, name_ml TEXT, district TEXT NOT NULL, latitude REAL, longitude REAL)`,
    `CREATE TABLE IF NOT EXISTS theatres (id INTEGER PRIMARY KEY AUTOINCREMENT, external_id TEXT UNIQUE, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, name_ml TEXT, city_id INTEGER NOT NULL, address TEXT NOT NULL, address_ml TEXT, lat REAL, lng REAL, screens_count INTEGER NOT NULL DEFAULT 1, amenities TEXT NOT NULL DEFAULT '[]', logo_url TEXT, local_logo_path TEXT, source_ids TEXT, raw_names TEXT)`,
    `CREATE TABLE IF NOT EXISTS movies (id INTEGER PRIMARY KEY AUTOINCREMENT, external_id TEXT UNIQUE, slug TEXT NOT NULL UNIQUE, title TEXT NOT NULL, title_ml TEXT, tmdb_id INTEGER, poster_url TEXT, runtime_min INTEGER, certificate TEXT, status TEXT NOT NULL DEFAULT 'now_showing', release_date TEXT, languages TEXT NOT NULL DEFAULT '[]', genres TEXT NOT NULL DEFAULT '[]', rating TEXT, synopsis TEXT, cast_crew TEXT)`,
    `CREATE TABLE IF NOT EXISTS screens (id INTEGER PRIMARY KEY AUTOINCREMENT, theatre_id INTEGER NOT NULL, name TEXT NOT NULL, formats TEXT NOT NULL DEFAULT '[]')`,
    `CREATE TABLE IF NOT EXISTS shows (id INTEGER PRIMARY KEY AUTOINCREMENT, show_hash TEXT UNIQUE, movie_id INTEGER NOT NULL, screen_id INTEGER NOT NULL, starts_at TEXT NOT NULL, start_ts INTEGER, language TEXT NOT NULL, format TEXT NOT NULL, price_min INTEGER, price_max INTEGER, prices TEXT, status TEXT, booking_urls TEXT, updated_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS booking_sources (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, base_url TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS show_prices (id INTEGER PRIMARY KEY AUTOINCREMENT, show_id INTEGER NOT NULL, source_id INTEGER NOT NULL, price_inr INTEGER NOT NULL, status TEXT DEFAULT 'available', booking_url TEXT NOT NULL, fetched_at TEXT NOT NULL)`,
  ];
  for (const s of stmts) {
    await client.execute(s);
  }
}

function baseFixtures() {
  return {
    cities: [{ city_slug: 'kochi', city_name: 'Kochi', district: 'Ernakulam', latitude: 9.93, longitude: 76.26 }],
    theatres: [
      { theatre_id: 'TA', name: 'Theatre A', primary_city_slug: 'kochi', address: 'Addr A' },
      { theatre_id: 'TB', name: 'Theatre B', primary_city_slug: 'kochi', address: 'Addr B' },
      { theatre_id: 'TC', name: 'Theatre C', primary_city_slug: 'kochi', address: 'Addr C' },
    ],
    movies: [
      { movie_id: 'movie-1', title: 'Movie 1', languages: ['Malayalam'], status: 'now_showing' as const, release_date: '2026-12-10' },
      { movie_id: 'upcoming-1', title: 'Upcoming Film', languages: ['Malayalam'], status: 'coming_soon' as const, release_date: '2027-01-21' },
    ],
  };
}

async function countShowsByTheatreDate(client: ReturnType<typeof createClient>) {
  const res = await client.execute(`
    SELECT t.external_id AS tid, substr(s.starts_at, 1, 10) AS dt, COUNT(*) AS cnt
    FROM shows s
    JOIN screens sc ON sc.id = s.screen_id
    JOIN theatres t ON t.id = sc.theatre_id
    GROUP BY t.external_id, substr(s.starts_at, 1, 10)
    ORDER BY tid, dt
  `);
  const map: Record<string, number> = {};
  for (const row of res.rows) {
    map[`${row.tid}::${row.dt}`] = Number(row.cnt);
  }
  return map;
}

async function run() {
  const { dbUrl, cleanup } = makeTempDbCopy();
  const client = createClient({ url: dbUrl });

  try {
    await initSchema(client);
    const today = '2026-12-21';
    const d1 = '2026-12-21';
    const d2 = '2026-12-22';
    const past = '2026-12-19';

    // Seed baseline: TA, TB, TC each have shows on d1 & d2, plus TA has a past show
    const initial = {
      ...baseFixtures(),
      showtimes: [
        { show_id: 'past-a', date: past, start_at: `${past}T18:00:00+05:30`, theatre_id: 'TA', movie_id: 'movie-1', screen_name: 'S1', prices: { bms: 150 }, price_min: 150, price_max: 150, booking_urls: { bms: 'https://example.com/p' } },
        { show_id: 'ta-d1-old', date: d1, start_at: `${d1}T10:00:00+05:30`, theatre_id: 'TA', movie_id: 'movie-1', screen_name: 'S1', prices: { bms: 150 }, price_min: 150, price_max: 150, booking_urls: { bms: 'https://example.com/1' } },
        { show_id: 'tb-d1-keep', date: d1, start_at: `${d1}T13:00:00+05:30`, theatre_id: 'TB', movie_id: 'movie-1', screen_name: 'S1', prices: { bms: 180 }, price_min: 180, price_max: 180, booking_urls: { bms: 'https://example.com/2' } },
        { show_id: 'tc-d1-clear', date: d1, start_at: `${d1}T16:00:00+05:30`, theatre_id: 'TC', movie_id: 'movie-1', screen_name: 'S1', prices: { bms: 200 }, price_min: 200, price_max: 200, booking_urls: { bms: 'https://example.com/3' } },
        { show_id: 'ta-d2-untouched', date: d2, start_at: `${d2}T19:00:00+05:30`, theatre_id: 'TA', movie_id: 'movie-1', screen_name: 'S1', prices: { bms: 170 }, price_min: 170, price_max: 170, booking_urls: { bms: 'https://example.com/4' } },
      ],
      scrape_manifest: {
        dates: [past, d1, d2],
        today_ist: past,
        succeeded_pairs: [
          ['TA', past],
          ['TA', d1],
          ['TB', d1],
          ['TC', d1],
          ['TA', d2],
        ] as [string, string][],
        failed_pairs: [] as [string, string][],
      },
    };
    await publishDatasetTransactional({ client, dataset: initial, todayIst: past });
    let counts = await countShowsByTheatreDate(client);
    assert.deepEqual(counts, {
      [`TA::${past}`]: 1,
      [`TA::${d1}`]: 1,
      [`TA::${d2}`]: 1,
      [`TB::${d1}`]: 1,
      [`TC::${d1}`]: 1,
    });
    console.log('PASS 0: Baseline seeded');

    // TEST 1 & 2: Partial scrape (only d1) where TA succeeds with 2 NEW shows, TB FAILS, TC succeeds with 0 shows
    const partial = {
      ...baseFixtures(),
      showtimes: [
        { show_id: 'ta-d1-new1', date: d1, start_at: `${d1}T11:00:00+05:30`, theatre_id: 'TA', movie_id: 'movie-1', screen_name: 'S1', prices: { bms: 160 }, price_min: 160, price_max: 160, booking_urls: { bms: 'https://example.com/n1' } },
        { show_id: 'ta-d1-new2', date: d1, start_at: `${d1}T15:00:00+05:30`, theatre_id: 'TA', movie_id: 'movie-1', screen_name: 'S1', prices: { bms: 160 }, price_min: 160, price_max: 160, booking_urls: { bms: 'https://example.com/n2' } },
      ],
      scrape_manifest: {
        dates: [d1],
        today_ist: today,
        succeeded_pairs: [
          ['TA', d1],
          ['TC', d1], // Loaded fine with 0 shows -> clears old TC show
        ] as [string, string][],
        failed_pairs: [['TB', d1]] as [string, string][], // Failed -> keeps TB show!
      },
    };
    const r1 = await publishDatasetTransactional({ client, dataset: partial, todayIst: today });
    counts = await countShowsByTheatreDate(client);
    assert.equal(r1.deletedPastShows, 1, 'Past show (< today IST) should be deleted');
    assert.deepEqual(counts, {
      [`TA::${d1}`]: 2, // replaced with 2 new shows
      [`TA::${d2}`]: 1, // untouched (partial scrape!)
      [`TB::${d1}`]: 1, // kept (failed venue!)
      // TC::d1 cleared (succeeded with 0 shows!)
    });
    console.log('PASS 1: Partial scrape preserves unscraped dates + deletes past shows');
    console.log('PASS 2: Failed venue keeps existing shows; 0-show succeeded venue clears old shows');

    // TEST 3: Idempotent double publish (run exact same partial publish again)
    await publishDatasetTransactional({ client, dataset: partial, todayIst: today });
    const countsAfterDouble = await countShowsByTheatreDate(client);
    assert.deepEqual(countsAfterDouble, counts, 'Double publish must be idempotent');
    console.log('PASS 3: Double publish is idempotent with zero duplicates');

    // TEST 4: Failed transaction rolls back cleanly (missing manifest throws before modifying DB)
    const beforeFail = await countShowsByTheatreDate(client);
    await assert.rejects(
      () =>
        publishDatasetTransactional({
          client,
          dataset: { ...baseFixtures(), showtimes: [] },
          todayIst: today,
        }),
      /missing scrape_manifest/,
    );
    // Simulate mid-transaction constraint/SQL error by injecting a bad show_hash trigger
    await client.execute(`
      CREATE TRIGGER fail_on_boom BEFORE INSERT ON shows
      WHEN NEW.show_hash = 'boom'
      BEGIN
        SELECT RAISE(ABORT, 'simulated failure');
      END;
    `);
    const failing = {
      ...baseFixtures(),
      showtimes: [
        { show_id: 'boom', date: d1, start_at: `${d1}T20:00:00+05:30`, theatre_id: 'TA', movie_id: 'movie-1', screen_name: 'S1', prices: { bms: 190 }, price_min: 190, price_max: 190, booking_urls: { bms: 'https://example.com/b' } },
      ],
      scrape_manifest: {
        dates: [d1],
        today_ist: today,
        succeeded_pairs: [['TA', d1]] as [string, string][],
        failed_pairs: [] as [string, string][],
      },
    };
    await assert.rejects(() => publishDatasetTransactional({ client, dataset: failing, todayIst: today }));
    const afterFail = await countShowsByTheatreDate(client);
    assert.deepEqual(afterFail, beforeFail, 'Failed transaction must roll back completely');
    console.log('PASS 4: Failed transaction rolled back with zero partial writes');

    // TEST 5: Coming-soon movie with 0 shows is NEVER deleted by pruning on a full run (0 failed pairs)
    const comingRes = await publishDatasetTransactional({
      client,
      dataset: {
        ...baseFixtures(),
        showtimes: [
          { show_id: 'ta-d1-new1', date: d1, start_at: `${d1}T11:00:00+05:30`, theatre_id: 'TA', movie_id: 'movie-1', screen_name: 'S1', prices: { bms: 160 }, price_min: 160, price_max: 160, booking_urls: { bms: 'https://example.com/n1' } },
        ],
        scrape_manifest: {
          dates: [d1],
          today_ist: today,
          succeeded_pairs: [
            ['TA', d1],
            ['TB', d1],
            ['TC', d1],
          ] as [string, string][],
          failed_pairs: [] as [string, string][],
        },
      },
      todayIst: today,
    });
    const csRow = await client.execute({
      sql: 'SELECT slug, status FROM movies WHERE slug = ?',
      args: ['upcoming-1'],
    });
    assert.equal(csRow.rows.length, 1, 'Coming-soon movie with 0 shows must NOT be pruned');
    assert.equal(csRow.rows[0].status, 'coming_soon');
    assert.equal(comingRes.prunedMovies, 0);
    console.log('PASS 5: Coming-soon movie with 0 shows was preserved during full-run pruning');

    // TEST 6: Coming-soon movies ABSENT from the scraped dataset survive unless release_date < today IST
    await client.execute({
      sql: `INSERT INTO movies (external_id, slug, title, status, release_date, languages, genres) VALUES (?, ?, ?, ?, ?, '[]', '[]')`,
      args: ['cs-absent-future', 'cs-absent-future', 'Absent Future Film', 'coming_soon', '2027-02-14'],
    });
    await client.execute({
      sql: `INSERT INTO movies (external_id, slug, title, status, release_date, languages, genres) VALUES (?, ?, ?, ?, ?, '[]', '[]')`,
      args: ['cs-absent-unknown', 'cs-absent-unknown', 'Absent Unknown Date Film', 'coming_soon', null],
    });
    await client.execute({
      sql: `INSERT INTO movies (external_id, slug, title, status, release_date, languages, genres) VALUES (?, ?, ?, ?, ?, '[]', '[]')`,
      args: ['cs-absent-past', 'cs-absent-past', 'Absent Past Release Film', 'coming_soon', '2026-12-01'],
    });

    const absentRes = await publishDatasetTransactional({
      client,
      dataset: {
        ...baseFixtures(),
        movies: [
          { movie_id: 'movie-1', title: 'Movie 1', languages: ['Malayalam'], status: 'now_showing' as const, release_date: '2026-12-10' },
        ],
        showtimes: [
          { show_id: 'ta-d1-new1', date: d1, start_at: `${d1}T11:00:00+05:30`, theatre_id: 'TA', movie_id: 'movie-1', screen_name: 'S1', prices: { bms: 160 }, price_min: 160, price_max: 160, booking_urls: { bms: 'https://example.com/n1' } },
        ],
        scrape_manifest: {
          dates: [d1],
          today_ist: today,
          succeeded_pairs: [
            ['TA', d1],
            ['TB', d1],
            ['TC', d1],
          ] as [string, string][],
          failed_pairs: [] as [string, string][],
        },
      },
      todayIst: today,
    });
    const remainingSlugs = (
      await client.execute(`SELECT slug FROM movies WHERE status = 'coming_soon' ORDER BY slug`)
    ).rows.map((r) => String(r.slug));
    assert.deepEqual(
      remainingSlugs,
      ['cs-absent-future', 'cs-absent-unknown', 'upcoming-1'],
      'Absent coming_soon movies with future/unknown release dates must survive; past release_date must be pruned',
    );
    assert.equal(absentRes.prunedMovies, 1, 'Only the past-release absent coming_soon movie should be pruned');
    console.log('PASS 6: Absent coming_soon movies (future & unknown date) survived; past-release movie pruned');

    console.log('\nALL 6 LOCAL DB PUBLISH TESTS PASSED.');
  } finally {
    client.close();
    cleanup();
  }
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
