import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { closeDb, createMemoryDb, platformIdByCode, setDbForTests } from '../src/database/index.js';
import { syncKeralaGeography } from '../src/lib/logger.js';
import { cronExpressionFor, nextRunAt, pauseScheduler, resumeScheduler, setIntervalHours, stopScheduler, state } from '../src/scheduler/index.js';
import { getSettings } from '../src/services/settings.js';

let db;

beforeEach(() => {
  db = createMemoryDb();
  syncKeralaGeography(db);
  setDbForTests(db);
});

afterEach(() => {
  stopScheduler();
  closeDb();
});

test('cron expression follows the configured interval', () => {
  assert.equal(cronExpressionFor(2), '0 */2 * * *');
  assert.equal(cronExpressionFor(4), '0 */4 * * *');
  assert.equal(cronExpressionFor(1), '0 */1 * * *');
  assert.equal(cronExpressionFor(24), '0 0 * * *');
  assert.equal(cronExpressionFor(99), '0 0 * * *');
  // A missing/zero interval falls back to the 2-hour default.
  assert.equal(cronExpressionFor(0), '0 */2 * * *');
});

test('next run is the next even IST hour slot', () => {
  // 10:15Z = 15:45 IST -> next 2h slot is 16:00 IST = 10:30Z
  assert.equal(nextRunAt(2, new Date('2026-12-02T10:15:00.000Z')).toISOString(), '2026-12-02T10:30:00.000Z');
  // Exactly on a slot returns the following slot, never the current instant.
  assert.equal(nextRunAt(2, new Date('2026-12-02T10:30:00.000Z')).toISOString(), '2026-12-02T12:30:00.000Z');
  // 23:10 IST -> next 2h slot is 00:00 IST the following day.
  assert.equal(nextRunAt(2, new Date('2026-12-02T17:40:00.000Z')).toISOString(), '2026-12-02T18:30:00.000Z');
  // Daily interval lands on midnight IST.
  assert.equal(nextRunAt(24, new Date('2026-12-02T10:15:00.000Z')).toISOString(), '2026-12-02T18:30:00.000Z');
});

test('pause and resume toggle the scheduler state and persist the setting', () => {
  const pausedState = pauseScheduler({ database: db });
  assert.equal(pausedState.paused, true);
  assert.equal(pausedState.taskActive, false);
  assert.equal(pausedState.nextRunAt, null);
  assert.equal(getSettings(db).schedulerPaused, true);

  const resumed = resumeScheduler({ database: db });
  assert.equal(resumed.paused, false);
  assert.equal(resumed.taskActive, true);
  assert.equal(resumed.cronExpression, '0 */2 * * *');
  assert.ok(resumed.nextRunAt);
  assert.equal(getSettings(db).schedulerPaused, false);
});

test('changing the interval rewrites the cron expression', () => {
  const next = setIntervalHours(6, { database: db });
  assert.equal(next.intervalHours, 6);
  assert.equal(next.cronExpression, '0 */6 * * *');
  assert.equal(getSettings(db).collectionIntervalHours, 6);
});

test('scheduler state reports platform activity honestly', () => {
  const current = state({ database: db });
  assert.equal(current.timezone, 'Asia/Kolkata');
  assert.equal(current.running, false);
  assert.deepEqual(current.activePlatforms, []);
  assert.equal(typeof current.intervalHours, 'number');
  assert.ok(db.prepare('SELECT id FROM platforms WHERE code = ?').get('bms').id === platformIdByCode('bms', db));
});
