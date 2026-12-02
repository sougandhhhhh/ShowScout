import config from '../config/index.js';
import { getDb } from '../database/index.js';
import { settingsUpdateSchema } from '../../../shared/schemas/index.js';

export const SETTING_KEYS = {
  collectionIntervalHours: 'collectionIntervalHours',
  schedulerPaused: 'schedulerPaused',
  matchingAutoMergeThreshold: 'matchingAutoMergeThreshold',
  matchingSuggestionThreshold: 'matchingSuggestionThreshold',
  connectorBmsMethod: 'connectorBmsMethod',
  connectorDistrictMethod: 'connectorDistrictMethod',
  demoMode: 'demoMode',
};

export function defaultSettings() {
  return {
    collectionIntervalHours: config.collection.defaultIntervalHours,
    schedulerPaused: !config.collection.enabled,
    matchingAutoMergeThreshold: config.matching.autoMergeThreshold,
    matchingSuggestionThreshold: config.matching.suggestionThreshold,
    connectorBmsMethod: config.connectors.bms.method,
    connectorDistrictMethod: config.connectors.district.method,
    demoMode: config.dataMode === 'demo',
  };
}

export function getSettings(database = getDb()) {
  const settings = defaultSettings();
  const rows = database.prepare('SELECT key, value FROM settings').all();
  for (const row of rows) {
    if (!(row.key in settings)) continue;
    try {
      settings[row.key] = JSON.parse(row.value);
    } catch {
      // Ignore malformed rows; defaults remain in effect.
    }
  }
  return settings;
}

export function updateSettings(patch, database = getDb()) {
  const parsed = settingsUpdateSchema.parse(patch);
  const upsert = database.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  );

  const applied = {};
  database.transaction(() => {
    for (const [key, value] of Object.entries(parsed)) {
      upsert.run(key, JSON.stringify(value));
      applied[key] = value;
    }
  })();

  return { ...getSettings(database), ...applied };
}

/** Connector method currently selected at runtime (settings override env). */
export function connectorMethod(platformCode, database = getDb()) {
  const settings = getSettings(database);
  return platformCode === 'bms' ? settings.connectorBmsMethod : settings.connectorDistrictMethod;
}
