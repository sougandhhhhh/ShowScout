import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import config, { ensureDirectories } from '../config/index.js';
import logger from '../lib/logger.js';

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

/** Adds columns that were introduced after a database was first created. */
export function applyMigrations(database) {
  ensureColumn(database, 'collection_runs', 'note', 'TEXT');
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
  return database;
}

export default getDb;
