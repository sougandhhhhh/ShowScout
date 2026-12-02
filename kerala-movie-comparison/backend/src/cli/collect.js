#!/usr/bin/env node
/**
 * Manual collection from the terminal.
 *
 *   npm run collect -- --platform district --method live
 *   npm run collect -- --platform district --method live --cities kochi --max-cinemas 3
 *   npm run collect -- --platform bms --method live
 *
 * Flags are applied as environment overrides before the config module loads, so
 * a single run can be scoped without editing backend/.env.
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
if (args['max-cinemas']) process.env.DISTRICT_MAX_CINEMAS_PER_CITY = String(args['max-cinemas']);
if (args.days) process.env.DISTRICT_DATE_WINDOW_DAYS = String(args.days);
if (args.delay) process.env.DISTRICT_LIVE_DELAY_MS = String(args.delay);

// Imported only after the env overrides are in place: config reads process.env
// at module load, and ESM hoists static imports ahead of this code.
const { runPlatformCollection } = await import('../services/collection.js');
const { closeDb } = await import('../database/index.js');

console.log(`[collect] platform=${platform} method=${method}`);
let result;
try {
  result = await runPlatformCollection(platform, { trigger: 'manual', method });
} catch (error) {
  console.error(`[collect] failed: ${error.message}`);
  closeDb();
  process.exit(1);
} finally {
  closeDb();
}

console.log(JSON.stringify(result, null, 2));
process.exit(result?.status === 'failed' ? 1 : 0);
