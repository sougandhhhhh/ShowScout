import { getDb, platformIdByCode } from '../database/index.js';
import { BmsConnector } from '../connectors/bms/index.js';
import { DistrictConnector } from '../connectors/district/index.js';
import { hashSnapshot, ingestShows } from './ingest.js';
import { buildRunReport, evaluatePublishGates, writeRunReportFiles } from './report.js';
import { connectorMethod } from './settings.js';
import config from '../config/index.js';
import logger from '../lib/logger.js';

const activePlatforms = new Set();
let collectionLock = false;

export function createConnector(platformCode, database = getDb(), methodOverride = null) {
  const method = methodOverride || connectorMethod(platformCode, database);
  return platformCode === 'bms' ? new BmsConnector({ method }) : new DistrictConnector({ method });
}

function recordError(database, { runId, platformId, stage, message, detail }) {
  database
    .prepare('INSERT INTO collection_errors (run_id, platform_id, stage, message, detail) VALUES (?, ?, ?, ?, ?)')
    .run(runId, platformId, stage, String(message).slice(0, 1000), (detail || '').slice(0, 4000));
}

function finishRun(database, runId, values) {
  database
    .prepare(
      `UPDATE collection_runs SET
         status = @status,
         finished_at = @finished_at,
         duration_ms = @duration_ms,
         records_fetched = @records_fetched,
         records_inserted = @records_inserted,
         records_updated = @records_updated,
         records_skipped = @records_skipped,
         records_failed = @records_failed,
         snapshot_hash = @snapshot_hash,
         error_summary = @error_summary,
         hubs_json = @hubs_json,
         counts_json = @counts_json,
         warnings_json = @warnings_json,
         report_json = @report_json,
         gates_passed = @gates_passed
       WHERE id = @id`,
    )
    .run({
      id: runId,
      hubs_json: null,
      counts_json: null,
      warnings_json: null,
      report_json: null,
      gates_passed: null,
      ...values,
    });
}

/**
 * Runs one platform's collection in isolation. A failure here never prevents
 * the other platform from collecting, and never throws to the caller.
 */
export async function runPlatformCollection(
  platformCode,
  { trigger = 'manual', database = getDb(), method = null, dropExplanation = null, writeReport = true } = {},
) {
  if (!['bms', 'district'].includes(platformCode)) {
    return { platform: platformCode, status: 'failed', error: `Unknown platform "${platformCode}". Use bms or district.` };
  }
  if (activePlatforms.has(platformCode)) {
    logger.warn('collection.skipped.overlap', { platform: platformCode, trigger });
    return { platform: platformCode, status: 'skipped', reason: 'A collection for this platform is already running.' };
  }

  const platformId = platformIdByCode(platformCode, database);
  const connector = createConnector(platformCode, database, method);
  const startedAt = new Date().toISOString();
  const dataMode = connector.isDemo ? 'demo' : 'live';

  const previousActiveShows = database
    .prepare(`SELECT COUNT(*) AS count FROM showtimes WHERE platform_id = ? AND status = 'active'`)
    .get(platformId).count;

  const runInsert = database
    .prepare('INSERT INTO collection_runs (platform_id, trigger, status, data_mode, started_at) VALUES (?, ?, ?, ?, ?)')
    .run(platformId, trigger, 'running', dataMode, startedAt);
  const runId = Number(runInsert.lastInsertRowid);

  database
    .prepare('UPDATE platforms SET adapter = ? WHERE id = ?')
    .run(connector.method, platformId);

  activePlatforms.add(platformCode);
  logger.info('collection.start', { platform: platformCode, runId, trigger, method: connector.method });

  try {
    const result = await connector.collect();
    const fetched = result.shows.length;
    const snapshotHash = hashSnapshot(result.shows);

    const previous = database
      .prepare(
        `SELECT id, started_at FROM collection_runs
         WHERE platform_id = ? AND snapshot_hash = ? AND status IN ('success', 'partial') AND id <> ?`,
      )
      .get(platformId, snapshotHash, runId);

    // Non-live (demo/fixture) runs preserve short-circuit duplicate detection.
    if (previous && dataMode !== 'live') {
      finishRun(database, runId, {
        status: 'duplicate',
        finished_at: new Date().toISOString(),
        duration_ms: Date.now() - Date.parse(startedAt),
        records_fetched: fetched,
        records_inserted: 0,
        records_updated: 0,
        records_skipped: fetched,
        records_failed: 0,
        snapshot_hash: snapshotHash,
        error_summary: `Identical snapshot already ingested by run #${previous.id}; history left unchanged.`,
      });
      for (const entry of result.errors.slice(0, 25)) {
        recordError(database, { runId, platformId, ...entry });
      }
      logger.info('collection.duplicate', { platform: platformCode, runId, previousRun: previous.id });
      return {
        platform: platformCode,
        runId,
        status: 'duplicate',
        fetched,
        message: 'Snapshot already ingested; no new history written.',
        dataMode,
      };
    }

    const failedHubSlugs = (result.hubResults || [])
      .filter((h) => h.status === 'failed')
      .map((h) => h.slug);

    const counts = ingestShows(database, {
      platformId,
      shows: result.shows,
      theatres: result.theatres || [],
      failedHubSlugs,
      runId,
      markStaleMissing: dataMode === 'live' && platformCode === 'district',
    });

    for (const entry of [...result.errors, ...counts.errors].slice(0, 50)) {
      recordError(database, { runId, platformId, ...entry });
    }

    const failedEverything =
      (counts.failed > 0 && counts.inserted + counts.updated + counts.skipped === 0) ||
      (platformCode === 'bms' && dataMode === 'live' && fetched === 0);
    const status = failedEverything ? 'failed' : result.errors.length || counts.failed ? 'partial' : 'success';

    let gatesResult = null;
    let report = result.report || null;
    let reportFiles = null;

    if (dataMode === 'live' && platformCode === 'district') {
      gatesResult = evaluatePublishGates({
        collectionResult: result,
        database,
        platformId,
        previousShowCount: previousActiveShows || null,
        dropExplanation,
      });
      report = buildRunReport({
        runId,
        collectionResult: result,
        ingestCounts: counts,
        database,
        platformId,
        gatesResult,
      });
      if (writeReport && config.paths?.reportsDir) {
        reportFiles = writeRunReportFiles({ report, reportsDir: config.paths.reportsDir });
      }
    }

    finishRun(database, runId, {
      status,
      finished_at: new Date().toISOString(),
      duration_ms: Date.now() - Date.parse(startedAt),
      records_fetched: fetched,
      records_inserted: counts.inserted,
      records_updated: counts.updated,
      records_skipped: counts.skipped,
      records_failed: counts.failed + result.errors.length,
      snapshot_hash: status === 'failed' || previous ? null : snapshotHash,
      error_summary:
        status === 'success'
          ? null
          : `${result.errors.length} retrieval/validation error(s), ${counts.failed} ingestion error(s).`,
      hubs_json: result.hubResults?.length ? JSON.stringify(result.hubResults) : null,
      counts_json: JSON.stringify(counts),
      warnings_json: result.warnings?.length ? JSON.stringify(result.warnings) : null,
      report_json: report ? JSON.stringify(report) : null,
      gates_passed: gatesResult ? (gatesResult.passed ? 1 : 0) : null,
    });

    logger.info('collection.done', {
      platform: platformCode,
      runId,
      status,
      fetched,
      inserted: counts.inserted,
      updated: counts.updated,
      skipped: counts.skipped,
      markedStale: counts.markedStale,
      failed: counts.failed,
      gatesPassed: gatesResult?.passed ?? null,
    });

    return {
      platform: platformCode,
      runId,
      status,
      fetched,
      inserted: counts.inserted,
      updated: counts.updated,
      skipped: counts.skipped,
      markedStale: counts.markedStale,
      failed: counts.failed,
      priceObservations: counts.observed,
      dataMode,
      gatesPassed: gatesResult?.passed ?? null,
      reportFiles,
      report,
    };
  } catch (error) {
    const message = error.message || String(error);
    recordError(database, {
      runId,
      platformId,
      stage: error.stage || 'collection',
      message,
      detail: error.detail || error.stack,
    });
    finishRun(database, runId, {
      status: 'failed',
      finished_at: new Date().toISOString(),
      duration_ms: Date.now() - Date.parse(startedAt),
      records_fetched: 0,
      records_inserted: 0,
      records_updated: 0,
      records_skipped: 0,
      records_failed: 0,
      snapshot_hash: null,
      error_summary: message.slice(0, 1000),
    });
    logger.error('collection.failed', { platform: platformCode, runId, message, stage: error.stage });
    return { platform: platformCode, runId, status: 'failed', error: message, dataMode };
  } finally {
    activePlatforms.delete(platformCode);
  }
}

/** Runs both platforms sequentially so provider rate limits are respected. */
export async function runAllCollections({ trigger = 'manual', database = getDb() } = {}) {
  if (collectionLock) {
    return { skipped: true, reason: 'A collection cycle is already running.', results: [] };
  }
  collectionLock = true;
  try {
    const results = [];
    for (const platform of ['bms', 'district']) {
      results.push(await runPlatformCollection(platform, { trigger, database }));
    }
    return { skipped: false, results };
  } finally {
    collectionLock = false;
  }
}

/** Marks runs left in 'running' by a crash/restart as failed. */
export function failStaleRuns(database = getDb()) {
  const cutoffMinutes = config.collection.staleRunMinutes;
  const result = database
    .prepare(
      `UPDATE collection_runs
       SET status = 'failed', finished_at = ?,
           error_summary = 'Run abandoned (process restarted or stalled); marked failed by recovery.'
       WHERE status = 'running' AND started_at < datetime('now', ?)`,
    )
    .run(new Date().toISOString(), `-${cutoffMinutes} minutes`);
  if (result.changes) logger.warn('collection.staleRuns', { count: result.changes });
  return result.changes;
}

export function isCollectionRunning() {
  return activePlatforms.size > 0 || collectionLock;
}

export function runningPlatforms() {
  return [...activePlatforms];
}
