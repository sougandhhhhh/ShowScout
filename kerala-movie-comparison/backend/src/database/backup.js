/**
 * Consistent SQLite backup using the online backup API.
 * `node src/database/backup.js` or `import { backupDatabase }`
 */
import fs from 'node:fs';
import path from 'node:path';
import config from '../config/index.js';
import { getDb } from './index.js';
import logger from '../lib/logger.js';

const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');

export async function backupDatabase(db = getDb()) {
  fs.mkdirSync(config.paths.backupDir, { recursive: true });
  const target = path.join(config.paths.backupDir, `kerala-movies-${stamp()}.sqlite`);
  await db.backup(target);
  logger.info('database.backup', { file: target });

  // Retention: keep the newest N backups only.
  const backups = fs
    .readdirSync(config.paths.backupDir)
    .filter((file) => file.endsWith('.sqlite'))
    .sort()
    .reverse();
  for (const stale of backups.slice(config.database.backupRetention)) {
    fs.unlinkSync(path.join(config.paths.backupDir, stale));
  }
  return target;
}

const isDirectRun = process.argv[1] && process.argv[1].endsWith('backup.js');
if (isDirectRun) {
  const file = await backupDatabase();
  console.log(`[backup] wrote ${file}`);
  getDb().close();
}
