import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import config, { ensureDirectories } from '../config/index.js';
import logger from '../lib/logger.js';
import { BMS_KERALA_DISTRICTS } from '../models/bmsKeralaRegions.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let db = null;

/**
 * Opens (or reuses) the SQLite connection and applies the schema.
 * `file` may be ':memory:' for tests.
 */
export function getDb() {
  if (db) return db;

  ensureDirectories();
  const file = config.database.file;
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });

  db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma(`busy_timeout = ${config.database.busyTimeoutMs}`);

  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  db.exec(schema);
  applyMigrations(db);
  seedPlatforms(db);
  seedBmsDistrictCoverage(db);

  logger.info('database.ready', { file });
  return db;
}

/** Inserts the two supported platforms if they are not present yet. */
export function seedPlatforms(database = getDb()) {
  const insert = database.prepare(
    'INSERT INTO platforms (code, name, adapter) VALUES (?, ?, ?) ON CONFLICT(code) DO UPDATE SET name = excluded.name',
  );
  insert.run('bms', 'BookMyShow', config.connectors.bms.method);
  insert.run('district', 'District by Zomato', config.connectors.district.method);
}

/** Ensures all 14 Kerala districts exist in bms_district_coverage as not_tested until verified. */
export function seedBmsDistrictCoverage(database = getDb()) {
  const upsert = database.prepare(
    `INSERT INTO bms_district_coverage (district_slug, district_name, city_slug, region_codes_json, configured, status)
     VALUES (?, ?, ?, ?, 1, 'not_tested')
     ON CONFLICT(district_slug) DO UPDATE SET
       district_name = excluded.district_name,
       city_slug = excluded.city_slug,
       region_codes_json = excluded.region_codes_json`,
  );
  for (const entry of BMS_KERALA_DISTRICTS) {
    upsert.run(entry.districtSlug, entry.district, entry.primarySlug, JSON.stringify(entry.regionCodes));
  }
}

/** Adds columns that were introduced after a database was first created. */
export function applyMigrations(database) {
  ensureColumn(database, 'collection_runs', 'note', 'TEXT');
  ensureColumn(database, 'collection_runs', 'hubs_json', 'TEXT');
  ensureColumn(database, 'collection_runs', 'counts_json', 'TEXT');
  ensureColumn(database, 'collection_runs', 'warnings_json', 'TEXT');
  ensureColumn(database, 'collection_runs', 'report_json', 'TEXT');
  ensureColumn(database, 'collection_runs', 'gates_passed', 'INTEGER');

  ensureColumn(database, 'movies', 'raw_titles_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn(database, 'movies', 'release_year', 'INTEGER');
  ensureColumn(database, 'movies', 'tmdb_id', 'INTEGER');
  ensureColumn(database, 'movies', 'poster_url', 'TEXT');
  ensureColumn(database, 'movies', 'synopsis', 'TEXT');
  ensureColumn(database, 'movies', 'genres_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn(database, 'movies', 'certification', 'TEXT');
  ensureColumn(database, 'movies', 'runtime_minutes', 'INTEGER');
  ensureColumn(database, 'movies', 'cast_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn(database, 'movies', 'last_seen', 'TEXT');

  ensureColumn(database, 'theatres', 'pin', 'TEXT');
  ensureColumn(database, 'theatres', 'lat', 'REAL');
  ensureColumn(database, 'theatres', 'lng', 'REAL');
  ensureColumn(database, 'theatres', 'district_confidence', 'TEXT');
  ensureColumn(database, 'theatres', 'source_hub', 'TEXT');
  ensureColumn(database, 'theatres', 'source_hubs_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn(database, 'theatres', 'source_url', 'TEXT');
  ensureColumn(database, 'theatres', 'screens_count', 'INTEGER');
  ensureColumn(database, 'theatres', 'screens_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn(database, 'theatres', 'formats_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn(database, 'theatres', 'session_dates_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn(database, 'theatres', 'last_seen', 'TEXT');

  ensureColumn(database, 'showtimes', 'format_raw', 'TEXT');
  ensureColumn(database, 'showtimes', 'format_slug', 'TEXT');
  ensureColumn(database, 'showtimes', 'screen', 'TEXT');
  ensureColumn(database, 'showtimes', 'status', "TEXT NOT NULL DEFAULT 'active'");
  ensureColumn(database, 'showtimes', 'fetched_at', 'TEXT');
  ensureColumn(database, 'showtimes', 'provider', 'TEXT');
  ensureColumn(database, 'showtimes', 'source_type', 'TEXT');
  ensureColumn(database, 'showtimes', 'source_updated_at', 'TEXT');
  ensureColumn(database, 'showtimes', 'external_movie_id', 'TEXT');
  ensureColumn(database, 'showtimes', 'external_theatre_id', 'TEXT');
}

function ensureColumn(database, table, column, definition) {
  const columns = database.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((entry) => entry.name === column)) {
    database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    logger.info('database.migration', { table, column });
  }
}

export function platformIdByCode(code, database = getDb()) {
  const row = database.prepare('SELECT id FROM platforms WHERE code = ?').get(code);
  if (!row) throw new Error(`Unknown platform code: ${code}`);
  return row.id;
}

/** Runs `fn` inside a single SQLite transaction. */
export function withTransaction(fn) {
  const database = getDb();
  const wrapped = database.transaction(fn);
  return wrapped();
}

/** Test helper: swap in an isolated in-memory database. */
export function setDbForTests(database) {
  db = database;
}

export function closeDb() {
  if (db) {
    try {
      db.close();
    } finally {
      db = null;
    }
  }
}

export function createMemoryDb() {
  const database = new Database(':memory:');
  database.pragma('foreign_keys = ON');
  database.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  applyMigrations(database);
  seedPlatforms(database);
  seedBmsDistrictCoverage(database);
  return database;
}

export default getDb;
