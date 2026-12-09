import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Repository root of the kerala-movie-comparison app (backend/src/config -> root). */
export const APP_ROOT = path.resolve(__dirname, '../../..');
export const BACKEND_ROOT = path.resolve(APP_ROOT, 'backend');

// Only this app's own env file is loaded; unrelated repo-level files are ignored.
dotenv.config({ path: path.join(BACKEND_ROOT, '.env') });

const toBool = (value, fallback = false) => {
  if (value === undefined || value === null || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
};

const toInt = (value, fallback) => {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const toNumber = (value, fallback) => {
  const parsed = Number.parseFloat(value ?? '');
  return Number.isFinite(parsed) ? parsed : fallback;
};

/** Resolves relative paths against the app root, not the shell's cwd. */
const fromRoot = (value, fallback) => {
  const candidate = value || fallback;
  return path.isAbsolute(candidate) ? candidate : path.resolve(APP_ROOT, candidate);
};

export const dataDir = fromRoot(process.env.DATA_DIR, path.join(APP_ROOT, 'data'));

/** Identifies this collector to the sites it reads (no browser impersonation). */
const DEFAULT_USER_AGENT =
  process.env.COLLECTOR_USER_AGENT || 'ShowScout/1.0 (+https://showscoutindia.vercel.app; contact: hello@showscoutindia.vercel.app)';

const config = {
  env: process.env.NODE_ENV || 'development',
  // KERALA_API_PORT wins so a shell-wide PORT (set by another tool) cannot move the API.
  port: toInt(process.env.KERALA_API_PORT || process.env.PORT, 4000),
  host: process.env.HOST || '127.0.0.1',
  allowedOrigins: (
    process.env.ALLOWED_ORIGINS ||
    'http://localhost:5173,http://127.0.0.1:5173,http://localhost:8080,http://127.0.0.1:8080,http://localhost:4173'
  )
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),

  paths: {
    appRoot: APP_ROOT,
    dataDir,
    feedDir: fromRoot(process.env.FEED_DIR, path.join(dataDir, 'feeds')),
    databaseDir: fromRoot(process.env.DATABASE_DIR, path.join(dataDir, 'database')),
    backupDir: fromRoot(process.env.BACKUP_DIR, path.join(dataDir, 'backups')),
    cacheDir: fromRoot(process.env.CACHE_DIR, path.join(dataDir, 'cache')),
    reportsDir: fromRoot(process.env.REPORTS_DIR, path.join(dataDir, 'reports')),
    hubsFile: fromRoot(process.env.KERALA_HUBS_FILE, path.join(dataDir, 'kerala_hubs.json')),
    hubClassificationFile: fromRoot(process.env.HUB_CLASSIFICATION_FILE, path.join(dataDir, 'district-hub-classification.json')),
  },

  database: {
    file: fromRoot(process.env.DB_PATH, path.join(dataDir, 'database', 'kerala-movies.sqlite')),
    busyTimeoutMs: toInt(process.env.DB_BUSY_TIMEOUT_MS, 5000),
    backupRetention: toInt(process.env.DB_BACKUP_RETENTION, 14),
    backupOnStart: toBool(process.env.DB_BACKUP_ON_START, false),
  },

  /**
   * Data mode. `demo` marks every collection run as DEMO DATA. Flip to `live`
   * only after an authorized feed/HTML endpoint has been configured.
   */
  dataMode: (process.env.DATA_MODE || 'demo').toLowerCase() === 'live' ? 'live' : 'demo',
  autoSeedDemo: toBool(process.env.AUTO_SEED_DEMO, true),

  /**
   * Connector configuration. Every connector supports:
   *  - json   : authorized JSON feed (https URL or local file path)
   *  - html   : authorized static HTML page parsed with Cheerio
   *  - browser: authorized JavaScript-rendered page via Playwright
   *  - demo   : fictional fixtures shipped in data/feeds
   * No endpoint or selector is guessed; both must be configured explicitly.
   */
  connectors: {
    bms: {
      code: 'bms',
      name: 'BookMyShow',
      enabled: toBool(process.env.BMS_ENABLED, true),
      method: (process.env.BMS_METHOD || 'demo').toLowerCase(),
      apiUrl: process.env.BMS_API_URL || '',
      feedUrl: process.env.BMS_FEED_URL || '',
      feedFile: fromRoot(process.env.BMS_FEED_FILE, path.join(dataDir, 'feeds', 'bms-demo-feed.json')),
      htmlUrl: process.env.BMS_HTML_URL || '',
      htmlSelector: process.env.BMS_HTML_SELECTOR || '',
      browserUrl: process.env.BMS_BROWSER_URL || '',
      browserWaitSelector: process.env.BMS_BROWSER_WAIT_SELECTOR || '',
      apiKey: process.env.BMS_API_KEY || '',
      refreshIntervalSec: toInt(process.env.BMS_REFRESH_INTERVAL, 900),
      requestTimeoutMs: toInt(process.env.BMS_TIMEOUT_MS, 20000),
      rateLimitMs: toInt(process.env.BMS_RATE_LIMIT_MS, 1500),
      maxRetries: toInt(process.env.BMS_MAX_RETRIES, 3),
      userAgent: process.env.BMS_USER_AGENT || DEFAULT_USER_AGENT,
      /** `live` reads BookMyShow's public listing and cinema showtime pages. */
      liveCities: (process.env.BMS_CITIES || '')
        .split(',')
        .map((value) => value.trim().toLowerCase())
        .filter(Boolean),
      liveMaxMoviesPerCity: toInt(process.env.BMS_MAX_MOVIES_PER_CITY, 8),
      liveMaxCinemasPerCity: toInt(process.env.BMS_MAX_CINEMAS_PER_CITY, 25),
      liveDateWindowDays: toInt(process.env.BMS_DATE_WINDOW_DAYS, 2),
      /** Delay between BookMyShow page requests, so the run stays gentle. */
      liveDelayMs: toInt(process.env.BMS_LIVE_DELAY_MS, 1800),
      isDemo: true,
    },
    district: {
      code: 'district',
      name: 'District by Zomato',
      method: (process.env.DISTRICT_METHOD || 'demo').toLowerCase(),
      feedUrl: process.env.DISTRICT_FEED_URL || '',
      feedFile: fromRoot(process.env.DISTRICT_FEED_FILE, path.join(dataDir, 'feeds', 'district-demo-feed.json')),
      htmlUrl: process.env.DISTRICT_HTML_URL || '',
      htmlSelector: process.env.DISTRICT_HTML_SELECTOR || '',
      browserUrl: process.env.DISTRICT_BROWSER_URL || '',
      browserWaitSelector: process.env.DISTRICT_BROWSER_WAIT_SELECTOR || '',
      apiKey: process.env.DISTRICT_API_KEY || '',
      requestTimeoutMs: toInt(process.env.DISTRICT_TIMEOUT_MS, 20000),
      rateLimitMs: toInt(process.env.DISTRICT_RATE_LIMIT_MS, 1500),
      maxRetries: toInt(process.env.DISTRICT_MAX_RETRIES, 3),
      userAgent: process.env.DISTRICT_USER_AGENT || DEFAULT_USER_AGENT,
      /** `live` reads District's public server-rendered listing pages. */
      liveCities: (process.env.DISTRICT_CITIES || '')
        .split(',')
        .map((value) => value.trim().toLowerCase())
        .filter(Boolean),
      liveMaxCinemasPerCity: toInt(process.env.DISTRICT_MAX_CINEMAS_PER_CITY, 0),
      liveDateWindowDays: toInt(process.env.DISTRICT_DATE_WINDOW_DAYS, 0),
      /** Delay between District page requests (>= 1s with jitter) and concurrency <= 2. */
      liveDelayMs: Math.max(1000, toInt(process.env.DISTRICT_LIVE_DELAY_MS, 1100)),
      liveMaxConcurrency: Math.min(2, Math.max(1, toInt(process.env.DISTRICT_MAX_CONCURRENCY, 2))),
      isDemo: true,
    },
  },

  matching: {
    /** >= this score merges automatically. Below it, the match is only a suggestion. */
    autoMergeThreshold: toNumber(process.env.MATCH_AUTO_MERGE_THRESHOLD, 0.92),
    /** minimum score that creates a review suggestion at all. */
    suggestionThreshold: toNumber(process.env.MATCH_SUGGESTION_THRESHOLD, 0.55),
  },

  collection: {
    defaultIntervalHours: toInt(process.env.COLLECTION_INTERVAL_HOURS, 2),
    cronExpression: process.env.COLLECTION_CRON || '',
    timezone: process.env.COLLECTION_TIMEZONE || 'Asia/Kolkata',
    enabled: toBool(process.env.SCHEDULER_ENABLED, true),
    runOnStart: toBool(process.env.COLLECTION_RUN_ON_START, false),
    maxRetries: toInt(process.env.COLLECTION_MAX_RETRIES, 3),
    retryBaseDelayMs: toInt(process.env.COLLECTION_RETRY_BASE_MS, 1000),
    /** Runs marked 'running' longer than this are treated as abandoned. */
    staleRunMinutes: toInt(process.env.COLLECTION_STALE_MINUTES, 60),
  },

  security: {
    adminKey: process.env.ADMIN_API_KEY || '',
    allowLocalAdmin: toBool(process.env.ALLOW_LOCAL_ADMIN, true),
    rateLimitWindowMs: toInt(process.env.API_RATE_LIMIT_WINDOW_MS, 60_000),
    rateLimitMax: toInt(process.env.API_RATE_LIMIT_MAX, 300),
  },

  logLevel: (process.env.LOG_LEVEL || 'info').toLowerCase(),
};

export function ensureDirectories() {
  for (const dir of [
    config.paths.dataDir,
    config.paths.feedDir,
    config.paths.databaseDir,
    config.paths.backupDir,
    path.dirname(config.database.file),
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function loadKeralaConfig() {
  const file = path.join(__dirname, 'kerala.json');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export default config;
