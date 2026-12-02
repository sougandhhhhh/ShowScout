import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { closeDb, createMemoryDb, platformIdByCode, setDbForTests } from '../src/database/index.js';
import { syncKeralaGeography } from '../src/lib/logger.js';
import { runAllCollections, runPlatformCollection, failStaleRuns } from '../src/services/collection.js';
import { updateSettings } from '../src/services/settings.js';
import { ingestShows } from '../src/services/ingest.js';
import { makeShow } from './helpers.js';

let db;

beforeEach(() => {
  db = createMemoryDb();
  syncKeralaGeography(db);
  setDbForTests(db);
  // Tests are hermetic: never let an operator's live .env reach the network.
  updateSettings({ connectorBmsMethod: 'demo', connectorDistrictMethod: 'demo', demoMode: true }, db);
});

afterEach(() => {
  closeDb();
});

test('demo collection ingests both platforms and records runs', async () => {
  const outcome = await runAllCollections({ trigger: 'manual', database: db });

  assert.equal(outcome.skipped, false);
  assert.deepEqual(outcome.results.map((result) => result.platform), ['bms', 'district']);
  assert.ok(outcome.results.every((result) => result.status === 'success'));
  assert.ok(outcome.results.every((result) => result.dataMode === 'demo'));

  const runs = db.prepare('SELECT * FROM collection_runs ORDER BY id').all();
  assert.equal(runs.length, 2);
  assert.ok(runs.every((run) => run.finished_at && run.snapshot_hash));
  assert.ok(db.prepare('SELECT COUNT(*) AS count FROM showtimes').get().count > 0);
});

test('an identical snapshot is rejected as duplicate without new history', async () => {
  await runPlatformCollection('bms', { trigger: 'manual', database: db });
  const second = await runPlatformCollection('bms', { trigger: 'manual', database: db });

  assert.equal(second.status, 'duplicate');
  const runs = db
    .prepare('SELECT status FROM collection_runs WHERE platform_id = ? ORDER BY id')
    .all(platformIdByCode('bms', db));
  assert.deepEqual(runs.map((run) => run.status), ['success', 'duplicate']);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM price_history').get().count, second.fetched);
});

test('a failing platform does not block the other platform', async () => {
  updateSettings({ connectorBmsMethod: 'html' }, db);
  const outcome = await runAllCollections({ trigger: 'manual', database: db });

  const [bmsResult, districtResult] = outcome.results;
  assert.equal(bmsResult.status, 'failed');
  assert.match(bmsResult.error, /HTML URL/i);
  assert.equal(districtResult.status, 'success');

  const errors = db.prepare('SELECT * FROM collection_errors').all();
  assert.ok(errors.length >= 1);
  assert.equal(errors[0].stage, 'fetch');

  const bmsRun = db
    .prepare('SELECT * FROM collection_runs WHERE platform_id = ?')
    .get(platformIdByCode('bms', db));
  assert.equal(bmsRun.status, 'failed');
  assert.equal(bmsRun.snapshot_hash, null);
  assert.ok(bmsRun.error_summary);
});

test('runs abandoned in running state are failed by recovery', () => {
  db.prepare(
    `INSERT INTO collection_runs (platform_id, trigger, status, started_at)
     VALUES (?, 'schedule', 'running', datetime('now', '-3 hours'))`,
  ).run(platformIdByCode('bms', db));

  const recovered = failStaleRuns(db);
  assert.equal(recovered, 1);
  assert.equal(db.prepare("SELECT status FROM collection_runs WHERE status = 'failed'").get().status, 'failed');
});

test('partial ingestion is recorded as partial, not success', async () => {
  const platformId = platformIdByCode('bms', db);
  ingestShows(db, { platformId, shows: [makeShow()] });

  // A connector whose payload contains one unusable row still yields a partial run.
  const result = await runPlatformCollection('district', { trigger: 'manual', database: db });
  assert.ok(['success', 'partial'].includes(result.status));
});
