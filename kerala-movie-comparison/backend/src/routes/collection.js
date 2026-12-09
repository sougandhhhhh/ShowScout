import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { Router } from 'express';
import { getDb } from '../database/index.js';
import { runPlatformCollection, runAllCollections } from '../services/collection.js';
import { getBmsOperationalStatus } from '../services/bmsStatus.js';
import { asyncHandler } from '../middleware/errors.js';
import { requireAdmin } from '../middleware/security.js';
import * as scheduler from '../scheduler/index.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BMS_SCRAPER_DIR = path.resolve(__dirname, '..', '..', '..', 'bms_scraper');

async function invokePythonBmsScraper(args) {
  const pyExe = process.platform === 'win32'
    ? path.join(BMS_SCRAPER_DIR, '.venv', 'Scripts', 'python.exe')
    : path.join(BMS_SCRAPER_DIR, '.venv', 'bin', 'python');
  const { stdout } = await execFileAsync(pyExe, ['-m', 'bms_scraper.cli', ...args], {
    cwd: BMS_SCRAPER_DIR,
    timeout: 180_000,
    maxBuffer: 10 * 1024 * 1024,
  });
  return JSON.parse(stdout);
}

const router = Router();
const PLATFORMS = ['bms', 'district'];
const STATUSES = ['running', 'success', 'partial', 'failed', 'duplicate'];

router.get(
  '/collection/history',
  asyncHandler((req, res) => {
    const database = getDb();
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const pageSize = Math.min(100, Math.max(5, Number.parseInt(req.query.pageSize, 10) || 25));

    const clauses = [];
    const params = [];
    if (req.query.platform) {
      if (!PLATFORMS.includes(req.query.platform)) {
        return res.status(400).json({ error: 'validation_error', message: `platform must be one of ${PLATFORMS.join(', ')}` });
      }
      clauses.push('p.code = ?');
      params.push(req.query.platform);
    }
    if (req.query.status) {
      if (!STATUSES.includes(req.query.status)) {
        return res.status(400).json({ error: 'validation_error', message: `status must be one of ${STATUSES.join(', ')}` });
      }
      clauses.push('r.status = ?');
      params.push(req.query.status);
    }
    const where = clauses.length ? ` WHERE ${clauses.join(' AND ')}` : '';

    const total = database
      .prepare(`SELECT COUNT(*) AS total FROM collection_runs r JOIN platforms p ON p.id = r.platform_id${where}`)
      .get(...params).total;

    const rows = database
      .prepare(
        `SELECT r.*, p.code AS platform_code, p.name AS platform_name
         FROM collection_runs r JOIN platforms p ON p.id = r.platform_id${where}
         ORDER BY r.started_at DESC, r.id DESC
         LIMIT ? OFFSET ?`,
      )
      .all(...params, pageSize, (page - 1) * pageSize);

    const ids = rows.map((row) => row.id);
    const errorsByRun = new Map();
    if (ids.length) {
      const placeholders = ids.map(() => '?').join(',');
      const errorRows = database
        .prepare(
          `SELECT id, run_id, stage, message, detail, created_at FROM collection_errors
           WHERE run_id IN (${placeholders}) ORDER BY id ASC LIMIT 500`,
        )
        .all(...ids);
      for (const row of errorRows) {
        if (!errorsByRun.has(row.run_id)) errorsByRun.set(row.run_id, []);
        errorsByRun.get(row.run_id).push(row);
      }
    }

    const statusCounts = database
      .prepare(
        `SELECT status, COUNT(*) AS count FROM collection_runs GROUP BY status`,
      )
      .all()
      .reduce((accumulator, row) => ({ ...accumulator, [row.status]: row.count }), {});

    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    return res.json({
      items: rows.map((row) => ({
        id: row.id,
        platform: row.platform_code,
        platformName: row.platform_name,
        trigger: row.trigger,
        status: row.status,
        dataMode: row.data_mode,
        startedAt: row.started_at,
        finishedAt: row.finished_at,
        durationMs: row.duration_ms,
        fetched: row.records_fetched,
        inserted: row.records_inserted,
        updated: row.records_updated,
        skipped: row.records_skipped,
        failed: row.records_failed,
        note: row.note || null,
        errorSummary: row.error_summary,
        errors: errorsByRun.get(row.id) || [],
      })),
      pagination: { page, pageSize, total, totalPages, hasNext: page < totalPages, hasPrev: page > 1 },
      statusCounts,
      scheduler: scheduler.state(),
    });
  }),
);

router.get(
  '/collection/status',
  asyncHandler((req, res) => {
    res.json({ scheduler: scheduler.state(), lastCycle: scheduler.state().lastCycle });
  }),
);

router.post(
  '/collection/run',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const platform = req.body?.platform;
    if (platform && !PLATFORMS.includes(platform)) {
      return res.status(400).json({ error: 'validation_error', message: `platform must be one of ${PLATFORMS.join(', ')}` });
    }
    const result = platform
      ? await runPlatformCollection(platform, { trigger: 'manual' })
      : await runAllCollections({ trigger: 'manual' });
    return res.status(202).json(result);
  }),
);

router.post(
  '/collection/pause',
  requireAdmin,
  asyncHandler((req, res) => {
    res.json({ paused: true, scheduler: scheduler.pauseScheduler() });
  }),
);

router.post(
  '/collection/resume',
  requireAdmin,
  asyncHandler((req, res) => {
    res.json({ paused: false, scheduler: scheduler.resumeScheduler() });
  }),
);

router.get(
  '/bms/status',
  asyncHandler((req, res) => {
    res.json(getBmsOperationalStatus(getDb()));
  }),
);

router.get(
  '/bms/logs',
  asyncHandler((req, res) => {
    const status = getBmsOperationalStatus(getDb());
    res.json({
      jobs: status.recentJobs || [],
      errors: status.recentErrors || [],
    });
  }),
);

router.post(
  '/bms/collect',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const mode = ['full', 'movies', 'showtimes', 'theatres', 'retry-failed'].includes(req.body?.mode)
      ? req.body.mode
      : 'full';
    const district = req.body?.district ? String(req.body.district).trim() : '';
    const args = ['collect', '--mode', mode, '--json'];
    if (district) args.push('--districts', district);
    const result = await invokePythonBmsScraper(args);
    res.status(202).json({ result, status: getBmsOperationalStatus(getDb()) });
  }),
);

router.post(
  '/bms/jobs/retry-failed',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const result = await invokePythonBmsScraper(['collect', '--mode', 'retry-failed', '--json']);
    res.status(202).json({ result, status: getBmsOperationalStatus(getDb()) });
  }),
);

export default router;
