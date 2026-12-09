#!/usr/bin/env node
/**
 * Manual collection from the terminal.
 *
 *   npm run collect -- --platform district --method live
 *   npm run collect -- --platform district --method live --cities kochi --max-cinemas 3
 *   npm run collect -- --platform district --method live --full-rescan
 *   npm run collect -- --platform bms --method live
 */
function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[index + 1];
    if (next && !next.startsWith('--')) {
      args[key] = next;
      index += 1;
    } else {
      args[key] = true;
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const platform = String(args.platform || 'district').toLowerCase();
const method = args.method ? String(args.method).toLowerCase() : 'live';

if (args.cities) process.env.DISTRICT_CITIES = String(args.cities);
if (args['max-cinemas'] !== undefined) process.env.DISTRICT_MAX_CINEMAS_PER_CITY = String(args['max-cinemas']);
if (args.days !== undefined) process.env.DISTRICT_DATE_WINDOW_DAYS = String(args.days);
if (args.delay !== undefined) process.env.DISTRICT_LIVE_DELAY_MS = String(args.delay);

const { runPlatformCollection } = await import('../services/collection.js');
const { syncKeralaGeography } = await import('../lib/logger.js');
const { getDb, closeDb } = await import('../database/index.js');

const db = getDb();
syncKeralaGeography(db);

console.log(`[collect] platform=${platform} method=${method}`);
let result;
try {
  result = await runPlatformCollection(platform, {
    trigger: 'manual',
    method,
    database: db,
    dropExplanation: args['drop-reason'] ? String(args['drop-reason']) : null,
  });
} catch (error) {
  console.error(`[collect] failed: ${error.message}`);
  closeDb();
  process.exit(1);
} finally {
  closeDb();
}

const summary = {
  ...result,
  report: result?.report?.hubs
    ? {
        publishGates: result.report.publishGates,
        shows: result.report.shows,
        hubs: { discovered: result.report.hubs.discovered, read: result.report.hubs.read, failed: result.report.hubs.failed },
        cinemas: { listedUnique: result.report.cinemas.listedUnique, stored: result.report.cinemas.stored, warned: result.report.cinemas.warned },
      }
    : result?.report || undefined,
};
console.log(JSON.stringify(summary, null, 2));
process.exit(result?.status === 'failed' ? 1 : 0);
