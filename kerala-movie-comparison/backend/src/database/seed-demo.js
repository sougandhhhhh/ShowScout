/**
 * Seeds the database with the fictional demo fixtures.
 * `npm run seed` (add `--force` to re-ingest even when data exists).
 */
import { getDb } from './index.js';
import { syncKeralaGeography } from '../lib/logger.js';
import { runAllCollections } from '../services/collection.js';

export async function ensureDemoData({ database = getDb(), force = false } = {}) {
  const existing = database.prepare('SELECT COUNT(*) AS count FROM showtimes').get().count;
  const geography = syncKeralaGeography(database);
  if (existing > 0 && !force) {
    return { seeded: false, reason: `${existing} showtimes already present`, geography };
  }
  const outcome = await runAllCollections({ trigger: 'startup', database });
  return { seeded: true, geography, results: outcome.results };
}

const isDirectRun = process.argv[1] && process.argv[1].endsWith('seed-demo.js');
if (isDirectRun) {
  const force = process.argv.includes('--force');
  const result = await ensureDemoData({ force });
  const showtimes = getDb().prepare('SELECT COUNT(*) AS count FROM showtimes').get().count;
  console.log(JSON.stringify({ ...result, showtimes }, null, 2));
  getDb().close();
}

export default ensureDemoData;
