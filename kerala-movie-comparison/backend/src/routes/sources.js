import { Router } from 'express';
import config from '../config/index.js';
import { getDb } from '../database/index.js';
import { getSettings } from '../services/settings.js';
import { IMPORT_COLUMNS, parseImportContent, runManualImport } from '../services/import.js';
import { probeDistrictAccess, DISTRICT_CITIES } from '../crawlers/districtLive.js';
import { probeBmsAccess, BMS_PUBLIC_URLS } from '../crawlers/bmsLive.js';
import { loadRobots } from '../crawlers/robots.js';
import { asyncHandler } from '../middleware/errors.js';
import { requireAdmin } from '../middleware/security.js';
import logger from '../lib/logger.js';

const router = Router();

const PROBE_TTL_MS = 10 * 60 * 1000;
const probeCache = new Map();

/** Probes are cached so opening the page does not hammer either provider. */
async function cachedProbe(key, run) {
  const cached = probeCache.get(key);
  if (cached && Date.now() - cached.at < PROBE_TTL_MS) return { ...cached.value, cached: true };
  const value = await run();
  probeCache.set(key, { at: Date.now(), value });
  return { ...value, cached: false };
}

function lastRun(database, code) {
  return database
    .prepare(
      `SELECT r.id, r.status, r.trigger, r.data_mode, r.started_at, r.finished_at, r.records_fetched,
              r.records_inserted, r.note, r.error_summary
       FROM collection_runs r JOIN platforms p ON p.id = r.platform_id
       WHERE p.code = ? ORDER BY r.started_at DESC, r.id DESC LIMIT 1`,
    )
    .get(code);
}

function robotsSummary(entry) {
  return {
    url: entry.url,
    status: entry.status,
    error: entry.error,
    fetchedAt: entry.fetchedAt,
    disallowCount: (entry.rules || []).filter((rule) => !rule.allow).length,
    // District/BookMyShow disallow query strings and checkout paths; the
    // listing paths this app reads are allowed.
    rules: (entry.rules || []).filter((rule) => !rule.allow).slice(0, 8).map((rule) => rule.path),
  };
}

router.get(
  '/sources',
  asyncHandler(async (req, res) => {
    const database = getDb();
    const settings = getSettings(database);
    const districtMethod = settings.connectorDistrictMethod;
    const bmsMethod = settings.connectorBmsMethod;

    const probeMonitorApi = async () => {
      if (!config.connectors.bms.apiUrl) {
        return { available: false, status: null, challenged: false, detail: 'BMS_API_URL not set for monitor_api' };
      }
      try {
        const headers = config.connectors.bms.apiKey ? { authorization: `Bearer ${config.connectors.bms.apiKey}` } : {};
        const resp = await fetch(`${config.connectors.bms.apiUrl.replace(/\/+$/, '')}/healthz`, {
          headers,
          signal: AbortSignal.timeout(5000),
        });
        return { available: resp.ok, status: resp.status, challenged: resp.status === 403, detail: `BMS Monitor HTTP ${resp.status}` };
      } catch (err) {
        return { available: false, status: null, challenged: false, detail: err.message };
      }
    };

    const [districtProbe, bmsProbe, districtRobots, bmsRobots] = await Promise.all([
      cachedProbe('district', () => probeDistrictAccess({ timeoutMs: 10000, userAgent: config.connectors.district.userAgent })),
      bmsMethod === 'monitor_api'
        ? cachedProbe('bms-monitor', probeMonitorApi)
        : cachedProbe('bms', () => probeBmsAccess({ timeoutMs: config.connectors.bms.requestTimeoutMs })),
      loadRobots('https://www.district.in', { userAgent: config.connectors.district.userAgent }),
      loadRobots('https://in.bookmyshow.com', { userAgent: config.connectors.bms.userAgent }),
    ]);

    const statusOf = (method, probe) => {
      if (method === 'demo') return 'demo';
      if (method === 'live' || method === 'monitor_api') return probe.available ? 'available' : 'blocked';
      return 'configured';
    };

    res.json({
      dataMode: settings.demoMode ? 'demo' : 'live',
      platforms: [
        {
          code: 'bms',
          name: 'BookMyShow',
          method: bmsMethod,
          availability: statusOf(bmsMethod, bmsProbe),
          probe: bmsProbe,
          robots: robotsSummary(bmsRobots),
          publicUrls: BMS_PUBLIC_URLS,
          lastRun: lastRun(database, 'bms') || null,
          note: bmsProbe.challenged
            ? 'BookMyShow answered this probe with a bot challenge. The live collector skips a challenged page and never retries or solves the challenge; the run reports what it could read.'
            : 'BookMyShow server-renders its city listing and cinema showtime pages. The live collector reads them one page at a time with a delay between requests; a challenged page is skipped rather than retried.',
        },
        {
          code: 'district',
          name: 'District by Zomato',
          method: districtMethod,
          availability: statusOf(districtMethod, districtProbe),
          probe: districtProbe,
          robots: robotsSummary(districtRobots),
          publicUrls: ['https://www.district.in/movies/cinemas-in-kochi'],
          cities: DISTRICT_CITIES,
          lastRun: lastRun(database, 'district') || null,
          note:
            'District server-renders its cinema pages, and robots.txt allows these listing paths. The live collector reads one page per cinema with a delay between requests.',
        },
      ],
      import: {
        formats: ['csv', 'json'],
        columns: IMPORT_COLUMNS,
        template: [
          IMPORT_COLUMNS.join(','),
          'Aadu 4,Malayalam,PVR Lulu Mall,Kochi,Ernakulam,2026-12-05,18:30,210,2D,96/120,',
          'Aadu 4,Malayalam,PVR Lulu Mall,Kochi,Ernakulam,2026-12-05,21:45,250,3D,40/80,',
        ].join('\n'),
      },
    });
  }),
);

router.post(
  '/import/preview',
  requireAdmin,
  asyncHandler((req, res) => {
    const { platform = 'bms', format = 'csv', content = '' } = req.body || {};
    if (!['bms', 'district'].includes(platform)) {
      return res.status(400).json({ error: 'validation_error', message: 'platform must be bms or district' });
    }
    const parsed = parseImportContent({ format, content });
    const preview = parsed.items.slice(0, 25).map((item) => ({
      movie: item.movie,
      theatre: item.theatre,
      city: item.city,
      district: item.district,
      date: item.date,
      language: item.language || null,
      format: item.format || null,
      showtimes: item.showtimes.length,
      prices: item.showtimes.map((slot) => slot.price).filter((value) => value !== null && value !== undefined),
      firstShow: item.showtimes[0] || null,
    }));

    return res.json({
      platform,
      format,
      rows: parsed.rowCount,
      items: parsed.items.length,
      showtimes: parsed.items.reduce((total, item) => total + item.showtimes.length, 0),
      errors: parsed.errors.slice(0, 50),
      preview,
      committable: parsed.items.length > 0,
    });
  }),
);

router.post(
  '/import/commit',
  requireAdmin,
  asyncHandler((req, res) => {
    const { platform = 'bms', format = 'csv', content = '', note = null } = req.body || {};
    const result = runManualImport({ platform, format, content, note });
    logger.info('import.committed', {
      platform,
      format,
      runId: result.runId,
      shows: result.shows,
      status: result.status,
    });
    return res.status(201).json(result);
  }),
);

export default router;
