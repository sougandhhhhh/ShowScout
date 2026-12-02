import config, { loadKeralaConfig } from '../config/index.js';

const LEVELS = { error: 0, warn: 1, info: 2, debug: 3 };
const threshold = LEVELS[config.logLevel] ?? LEVELS.info;

function emit(level, event, fields = {}) {
  if (LEVELS[level] > threshold) return;
  const entry = {
    ts: new Date().toISOString(),
    level,
    event,
    ...fields,
  };
  const line = JSON.stringify(entry);
  if (level === 'error') process.stderr.write(`${line}\n`);
  else process.stdout.write(`${line}\n`);
}

const logger = {
  error: (event, fields) => emit('error', event, fields),
  warn: (event, fields) => emit('warn', event, fields),
  info: (event, fields) => emit('info', event, fields),
  debug: (event, fields) => emit('debug', event, fields),
};

export default logger;

/**
 * Seeds districts and cities from the configurable Kerala mapping.
 * Idempotent: existing rows are left untouched.
 */
export function syncKeralaGeography(database) {
  const kerala = loadKeralaConfig();
  const insertDistrict = database.prepare(
    'INSERT INTO districts (name, slug, state) VALUES (?, ?, ?) ON CONFLICT(name) DO NOTHING',
  );
  const findDistrict = database.prepare('SELECT id FROM districts WHERE name = ?');
  const insertCity = database.prepare(
    `INSERT INTO cities (name, slug, district_id, state) VALUES (?, ?, ?, ?)
     ON CONFLICT(name, district_id) DO NOTHING`,
  );

  const slugify = (value) =>
    String(value)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

  let districts = 0;
  let cities = 0;

  database.transaction(() => {
    for (const district of kerala.districts) {
      const result = insertDistrict.run(district.name, district.slug || slugify(district.name), kerala.state);
      districts += result.changes;
      const row = findDistrict.get(district.name);
      for (const city of district.cities || []) {
        const cityResult = insertCity.run(city, slugify(city), row.id, kerala.state);
        cities += cityResult.changes;
      }
    }
  })();

  return { districts, cities, totalDistricts: kerala.districts.length };
}
