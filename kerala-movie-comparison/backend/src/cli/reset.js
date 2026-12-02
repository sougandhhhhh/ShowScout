#!/usr/bin/env node
/**
 * Clears transactional data while keeping Kerala geography, platforms and
 * settings. Useful when switching from DEMO fixtures to a live source.
 *
 *   npm run reset -- --yes            # showtimes, prices, movies, theatres, runs, aliases
 *   npm run reset -- --yes --keep-runs
 *
 * Districts, cities, platforms and settings are never deleted.
 */
const args = process.argv.slice(2);
const confirmed = args.includes('--yes');
const keepRuns = args.includes('--keep-runs');

if (!confirmed) {
  console.log('This deletes all showtimes, price history, movies, theatres, aliases and collection runs.');
  console.log('Districts, cities, platforms and settings are kept.');
  console.log('Re-run with --yes to proceed.');
  process.exit(1);
}

const { getDb, closeDb } = await import('../database/index.js');

const tables = [
  'price_history',
  'showtimes',
  'collection_errors',
  ...(keepRuns ? [] : ['collection_runs']),
  'theatre_aliases',
  'movie_aliases',
  'theatres',
  'movies',
];

const db = getDb();
const removed = db.transaction(() => {
  const counts = {};
  for (const table of tables) {
    counts[table] = db.prepare(`DELETE FROM ${table}`).run().changes;
  }
  return counts;
})();

console.log('[reset] removed rows:', removed);
closeDb();
