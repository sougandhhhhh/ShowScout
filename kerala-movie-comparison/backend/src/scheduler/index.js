import cron from 'node-cron';
import config from '../config/index.js';
import { getDb } from '../database/index.js';
import logger from '../lib/logger.js';
import {
  failStaleRuns,
  isCollectionRunning,
  runAllCollections,
  runningPlatforms,
} from '../services/collection.js';
import { getSettings, updateSettings } from '../services/settings.js';

let task = null;
let lastCycle = null;
let startedAt = null;

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export function cronExpressionFor(hours) {
  const interval = Math.min(24, Math.max(1, Number(hours) || 2));
  return interval >= 24 ? '0 0 * * *' : `0 */${interval} * * *`;
}

/** Next scheduled slot (minute 0 of every Nth hour) in Asia/Kolkata. */
export function nextRunAt(hours, now = new Date()) {
  const interval = Math.min(24, Math.max(1, Number(hours) || 2));
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const next = new Date(ist);
  next.setUTCMinutes(0, 0, 0);

  const currentHour = ist.getUTCHours();
  let slot = Math.floor(currentHour / interval) * interval;
  if (slot <= currentHour) slot += interval;
  if (slot >= 24) {
    next.setUTCDate(next.getUTCDate() + 1);
    slot -= 24;
  }
  next.setUTCHours(slot);
  return new Date(next.getTime() - IST_OFFSET_MS);
}

async function runCycle(trigger) {
  logger.info('scheduler.cycle.start', { trigger, running: isCollectionRunning() });
  const cycle = {
    trigger,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    results: [],
  };
  try {
    const outcome = await runAllCollections({ trigger });
    cycle.results = outcome.results;
    cycle.skipped = Boolean(outcome.skipped);
  } catch (error) {
    cycle.error = error.message;
    logger.error('scheduler.cycle.failed', { message: error.message });
  } finally {
    cycle.finishedAt = new Date().toISOString();
    lastCycle = cycle;
  }
  return cycle;
}

function createTask(intervalHours) {
  const expression = cronExpressionFor(intervalHours);
  return cron.schedule(
    expression,
    () => {
      runCycle('schedule');
    },
    { timezone: config.collection.timezone },
  );
}

export function startScheduler({ database = getDb(), runOnStart = config.collection.runOnStart } = {}) {
  stopScheduler();
  startedAt = new Date().toISOString();
  const failures = failStaleRuns(database);
  const settings = getSettings(database);

  if (settings.schedulerPaused) {
    logger.info('scheduler.paused', { intervalHours: settings.collectionIntervalHours });
    return { started: false, paused: true, intervalHours: settings.collectionIntervalHours };
  }

  task = createTask(settings.collectionIntervalHours);
  logger.info('scheduler.started', {
    intervalHours: settings.collectionIntervalHours,
    cron: cronExpressionFor(settings.collectionIntervalHours),
    timezone: config.collection.timezone,
    recoveredRuns: failures,
  });

  if (runOnStart) runCycle('startup');

  return { started: true, paused: false, intervalHours: settings.collectionIntervalHours };
}

export function stopScheduler() {
  if (task) {
    task.stop();
    task = null;
  }
}

export function restartScheduler({ database = getDb() } = {}) {
  return startScheduler({ database });
}

export function pauseScheduler({ database = getDb() } = {}) {
  updateSettings({ schedulerPaused: true }, database);
  stopScheduler();
  logger.info('scheduler.pause');
  return state({ database });
}

export function resumeScheduler({ database = getDb() } = {}) {
  updateSettings({ schedulerPaused: false }, database);
  startScheduler({ database });
  logger.info('scheduler.resume');
  return state({ database });
}

export function setIntervalHours(hours, { database = getDb() } = {}) {
  const value = Math.min(24, Math.max(1, Number(hours)));
  updateSettings({ collectionIntervalHours: value }, database);
  const settings = getSettings(database);
  if (!settings.schedulerPaused) {
    stopScheduler();
    task = createTask(settings.collectionIntervalHours);
  }
  return state({ database });
}

export function state({ database = getDb() } = {}) {
  const settings = getSettings(database);
  const intervalHours = settings.collectionIntervalHours;
  return {
    paused: settings.schedulerPaused,
    enabled: !settings.schedulerPaused,
    intervalHours,
    cronExpression: cronExpressionFor(intervalHours),
    timezone: config.collection.timezone,
    nextRunAt: settings.schedulerPaused ? null : nextRunAt(intervalHours).toISOString(),
    startedAt,
    taskActive: Boolean(task),
    running: isCollectionRunning(),
    activePlatforms: runningPlatforms(),
    lastCycle,
  };
}

export async function runNow({ database = getDb(), trigger = 'manual' } = {}) {
  if (isCollectionRunning()) {
    return { skipped: true, reason: 'A collection cycle is already running.', results: [] };
  }
  return runCycle(trigger);
}

export default { startScheduler, stopScheduler, pauseScheduler, resumeScheduler, setIntervalHours, state, runNow, nextRunAt, cronExpressionFor };
