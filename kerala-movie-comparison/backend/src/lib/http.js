import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import logger from './logger.js';

export class HttpError extends Error {
  constructor(message, { status = null, retryable = false, url = null, blocked = false } = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.retryable = retryable;
    this.url = url;
    this.blocked = blocked;
  }
}

export class RepeatedBlockError extends Error {
  constructor(message, { blocks = 0, url = null, status = null } = {}) {
    super(message);
    this.name = 'RepeatedBlockError';
    this.blocks = blocks;
    this.url = url;
    this.status = status;
  }
}

const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);
const BLOCK_STATUS = new Set([403, 429]);

/** Rejects anything that is not plain http(s) - keeps file:, javascript: and data: out. */
export function assertSafeUrl(url) {
  let parsed;
  try {
    parsed = new URL(String(url));
  } catch {
    throw new HttpError(`Invalid URL: ${String(url).slice(0, 80)}`, { retryable: false });
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new HttpError(`Unsupported URL protocol: ${parsed.protocol}`, { retryable: false });
  }
  return parsed;
}

/** fetch() with an AbortSignal timeout; never hangs a collection run. */
export async function fetchWithTimeout(url, { timeoutMs = 20000, headers = {}, method = 'GET' } = {}) {
  assertSafeUrl(url);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method,
      headers: { accept: 'application/json, text/html;q=0.9, */*;q=0.5', ...headers },
      signal: controller.signal,
      redirect: 'follow',
    });
    return response;
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new HttpError(`Request timed out after ${timeoutMs}ms`, { retryable: true, url });
    }
    throw new HttpError(`Network error: ${error?.message || error}`, { retryable: true, url });
  } finally {
    clearTimeout(timer);
  }
}

/** Parses Retry-After header (seconds or HTTP-date) into ms, bounded safely. */
export function parseRetryAfterMs(headerValue, maxMs = 60000) {
  if (!headerValue) return null;
  const seconds = Number(headerValue);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(maxMs, Math.round(seconds * 1000));
  }
  const ts = Date.parse(String(headerValue));
  if (Number.isFinite(ts)) {
    return Math.min(maxMs, Math.max(0, ts - Date.now()));
  }
  return null;
}

/** Retries with exponential backoff and jitter. Only retryable failures are retried. */
export async function withRetry(
  operation,
  { retries = 3, baseDelayMs = 1000, label = 'request', onRetry = null } = {},
) {
  let attempt = 0;
  let lastError;
  while (attempt <= retries) {
    try {
      return await operation(attempt);
    } catch (error) {
      lastError = error;
      const retryable = error?.retryable !== false;
      if (!retryable || attempt === retries) break;
      const explicitWait = error?.retryAfterMs ?? null;
      const backoffWait = Math.round(baseDelayMs * 2 ** attempt * (1 + Math.random() * 0.25));
      const wait = explicitWait !== null ? Math.max(explicitWait, backoffWait) : backoffWait;
      logger.warn('http.retry', { label, attempt: attempt + 1, waitMs: wait, message: error?.message });
      if (onRetry) onRetry({ attempt: attempt + 1, waitMs: wait, error });
      await delay(wait);
      attempt += 1;
    }
  }
  throw lastError;
}

/**
 * Concurrency-bounded + min-delay-with-jitter rate limiter.
 * Enforces maxConcurrency <= 2 and spacing with positive jitter.
 */
export class RateLimiter {
  constructor(minIntervalMs = 1000, now = () => Date.now(), { maxConcurrency = 2, jitterMs = 300 } = {}) {
    this.minIntervalMs = Math.max(0, Number(minIntervalMs) || 0);
    this.jitterMs = Math.max(0, Number(jitterMs) || 0);
    this.maxConcurrency = Math.min(2, Math.max(1, Number(maxConcurrency) || 1));
    this.now = now;
    this.lastDispatchAt = 0;
    this.active = 0;
    this.waiters = [];
    this.dispatchChain = Promise.resolve();
  }

  async schedule(fn) {
    if (this.active >= this.maxConcurrency) {
      await new Promise((resolve) => this.waiters.push(resolve));
    }
    this.active += 1;
    try {
      await (this.dispatchChain = this.dispatchChain.then(async () => {
        const jitter = this.minIntervalMs > 0 && this.jitterMs > 0 ? Math.round(Math.random() * this.jitterMs) : 0;
        const targetInterval = this.minIntervalMs + jitter;
        const wait = Math.max(0, this.lastDispatchAt + targetInterval - this.now());
        if (wait > 0) await delay(wait);
        this.lastDispatchAt = this.now();
      }));
      return await fn();
    } finally {
      this.active -= 1;
      const next = this.waiters.shift();
      if (next) next();
    }
  }
}

/**
 * Persistent conditional-request cache (ETag / Last-Modified + body cache) plus
 * within-run URL deduplication and request audit logging.
 */
export class PoliteHttpClient {
  constructor({
    cacheDir = null,
    userAgent = 'ShowScout/1.0 (+https://showscoutindia.vercel.app; contact: hello@showscoutindia.vercel.app)',
    timeoutMs = 20000,
    minDelayMs = 1000,
    jitterMs = 350,
    maxConcurrency = 2,
    maxRetries = 3,
    retryBaseMs = 1200,
    maxConsecutiveBlocks = 5,
    enforceMinLiveDelay = true,
    fetcher = null,
  } = {}) {
    const effectiveDelay = enforceMinLiveDelay ? Math.max(1000, Number(minDelayMs) || 1000) : Math.max(0, Number(minDelayMs) || 0);
    this.cacheDir = cacheDir;
    if (this.cacheDir) fs.mkdirSync(this.cacheDir, { recursive: true });
    this.userAgent = userAgent;
    this.timeoutMs = timeoutMs;
    this.maxRetries = maxRetries;
    this.retryBaseMs = retryBaseMs;
    this.maxConsecutiveBlocks = Math.max(1, maxConsecutiveBlocks);
    this.fetcher = fetcher;
    this.limiter = new RateLimiter(effectiveDelay, () => Date.now(), {
      maxConcurrency: Math.min(2, Math.max(1, maxConcurrency)),
      jitterMs: enforceMinLiveDelay ? Math.max(150, jitterMs) : jitterMs,
    });
    this.runMemory = new Map();
    this.consecutiveBlocks = 0;
    this.stats = {
      requestsMade: 0,
      cacheHits: 0,
      conditional304s: 0,
      retries: 0,
      blocks: 0,
      blockEvents: [],
      logs: [],
    };
  }

  _cachePath(url) {
    if (!this.cacheDir) return null;
    const hash = crypto.createHash('sha256').update(url).digest('hex').slice(0, 32);
    return path.join(this.cacheDir, `${hash}.json`);
  }

  readDiskCache(url) {
    const file = this._cachePath(url);
    if (!file || !fs.existsSync(file)) return null;
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return null;
    }
  }

  writeDiskCache(url, record) {
    const file = this._cachePath(url);
    if (!file) return;
    try {
      fs.writeFileSync(file, JSON.stringify(record));
    } catch {
      // Cache write errors are non-fatal.
    }
  }

  isBlockResponse(status, body = '') {
    if (BLOCK_STATUS.has(status)) return true;
    const sample = String(body || '').slice(0, 1500);
    if (/<title>\s*(just a moment|attention required|access denied)/i.test(sample)) return true;
    return false;
  }

  /** Fetches a URL once per run (memory cache), using conditional GET if cached on disk. */
  async fetchText(url, { accept = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', skipRunMemory = false, skipConditional = false, beforeRequest = null } = {}) {
    if (!skipRunMemory && this.runMemory.has(url)) {
      this.stats.cacheHits += 1;
      return this.runMemory.get(url);
    }

    const promise = this._fetchWithPolicy(url, { accept, skipConditional, beforeRequest });
    if (!skipRunMemory) {
      this.runMemory.set(url, promise);
      promise.catch(() => {
        // Keep failed promises out of run cache only if needed? No, keep or delete on transient fail:
        this.runMemory.delete(url);
      });
    }
    return promise;
  }

  async _fetchWithPolicy(url, { accept, skipConditional, beforeRequest }) {
    if (this.consecutiveBlocks >= this.maxConsecutiveBlocks) {
      throw new RepeatedBlockError(
        `Stopping run after ${this.consecutiveBlocks} consecutive blocked responses (last: ${url})`,
        { blocks: this.consecutiveBlocks, url },
      );
    }

    const disk = skipConditional ? null : this.readDiskCache(url);

    return withRetry(
      async () => {
        if (this.consecutiveBlocks >= this.maxConsecutiveBlocks) {
          throw new RepeatedBlockError(
            `Stopping run after ${this.consecutiveBlocks} consecutive blocked responses`,
            { blocks: this.consecutiveBlocks, url },
          );
        }

        return this.limiter.schedule(async () => {
          if (beforeRequest) beforeRequest(url);
          const startedMs = Date.now();
          const headers = {
            accept,
            'accept-language': 'en-IN,en;q=0.9',
            'user-agent': this.userAgent,
          };
          if (disk?.body && disk?.etag) headers['if-none-match'] = disk.etag;
          if (disk?.body && disk?.lastModified) headers['if-modified-since'] = disk.lastModified;

          const response = this.fetcher
            ? await this.fetcher(url, { headers, timeoutMs: this.timeoutMs })
            : await fetchWithTimeout(url, { timeoutMs: this.timeoutMs, headers });

          this.stats.requestsMade += 1;
          const elapsedMs = Date.now() - startedMs;
          const status = response.status;

          logger.info('http.fetch', { url, status, elapsedMs, time: new Date().toISOString() });
          this.stats.logs.push({ url, status, elapsedMs, at: new Date().toISOString() });
          if (this.stats.logs.length > 1000) this.stats.logs.shift();

          if (status === 304 && disk?.body) {
            this.stats.conditional304s += 1;
            this.consecutiveBlocks = 0;
            this.writeDiskCache(url, { ...disk, validatedAt: new Date().toISOString() });
            return { status: 304, cached: true, text: disk.body, finalUrl: response.url || url };
          }

          const text = await response.text();
          if (this.isBlockResponse(status, text)) {
            this.consecutiveBlocks += 1;
            this.stats.blocks += 1;
            this.stats.blockEvents.push({ url, status, at: new Date().toISOString() });
            const retryAfterMs = parseRetryAfterMs(response.headers?.get?.('retry-after'));
            if (this.consecutiveBlocks >= this.maxConsecutiveBlocks) {
              throw new RepeatedBlockError(
                `Stopped after ${this.consecutiveBlocks} consecutive blocks (HTTP ${status} on ${url})`,
                { blocks: this.consecutiveBlocks, url, status },
              );
            }
            const err = new HttpError(`Blocked response ${status}`, {
              status,
              url,
              retryable: status === 429,
              blocked: true,
            });
            err.retryAfterMs = retryAfterMs;
            throw err;
          }

          if (!response.ok) {
            const retryable = RETRYABLE_STATUS.has(status);
            const err = new HttpError(`Page responded ${status}`, { status, url, retryable });
            err.retryAfterMs = parseRetryAfterMs(response.headers?.get?.('retry-after'));
            throw err;
          }

          this.consecutiveBlocks = 0;
          const etag = response.headers?.get?.('etag') || null;
          const lastModified = response.headers?.get?.('last-modified') || null;
          this.writeDiskCache(url, {
            url,
            status,
            etag,
            lastModified,
            fetchedAt: new Date().toISOString(),
            validatedAt: new Date().toISOString(),
            body: text,
          });
          return { status, cached: false, text, finalUrl: response.url || url };
        });
      },
      {
        retries: this.maxRetries,
        baseDelayMs: this.retryBaseMs,
        label: 'district-http',
        onRetry: () => {
          this.stats.retries += 1;
        },
      },
    );
  }
}

export async function fetchJson(url, { timeoutMs = 20000, headers = {}, retries = 3 } = {}) {
  return withRetry(
    async () => {
      const response = await fetchWithTimeout(url, { timeoutMs, headers });
      if (!response.ok) {
        throw new HttpError(`Feed responded ${response.status}`, {
          status: response.status,
          retryable: RETRYABLE_STATUS.has(response.status),
          url,
        });
      }
      try {
        return await response.json();
      } catch {
        throw new HttpError('Feed did not return valid JSON', { retryable: false, url });
      }
    },
    { retries, label: 'json-feed' },
  );
}

export async function fetchHtml(url, { timeoutMs = 20000, headers = {}, retries = 3 } = {}) {
  return withRetry(
    async () => {
      const response = await fetchWithTimeout(url, { timeoutMs, headers });
      if (!response.ok) {
        throw new HttpError(`Page responded ${response.status}`, {
          status: response.status,
          retryable: RETRYABLE_STATUS.has(response.status),
          url,
        });
      }
      return await response.text();
    },
    { retries, label: 'html-feed' },
  );
}
