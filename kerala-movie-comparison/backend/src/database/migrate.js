/**
 * Migration entry point: applies schema.sql and seeds Kerala geography.
 * `node src/database/migrate.js`
 */
import { getDb } from './index.js';
import { syncKeralaGeography } from '../lib/logger.js';

const db = getDb();
const result = syncKeralaGeography(db);
console.log(
  `[migrate] schema applied at ${db.name}; geography synced (${result.totalDistricts} districts, ${result.cities} new cities)`,
);
db.close();
