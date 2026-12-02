import { setTimeout as delay } from 'node:timers/promises';
import logger from './logger.js';

export class HttpError extends Error {
  constructor(message, { status = null, retryable = false, url = null } = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.retryable = retryable;
    this.url = url;
  }
}

const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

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

/** Retries with exponential backoff and jitter. Only retryable failures are retried. */
export async function withRetry(operation, { retries = 3, baseDelayMs = 500, label = 'request' } = {}) {
  let attempt = 0;
  let lastError;
  while (attempt <= retries) {
    try {
      return await operation(attempt);
    } catch (error) {
      lastError = error;
      const retryable = error?.retryable !== false;
      if (!retryable || attempt === retries) break;
      const wait = Math.round(baseDelayMs * 2 ** attempt * (1 + Math.random() * 0.2));
      logger.warn('http.retry', { label, attempt: attempt + 1, waitMs: wait, message: error?.message });
      await delay(wait);
      attempt += 1;
    }
  }
  throw lastError;
}

/** Serializes outbound calls so the provider rate limit is respected. */
export class RateLimiter {
  constructor(minIntervalMs = 0, now = () => Date.now()) {
    this.minIntervalMs = minIntervalMs;
    this.now = now;
    this.lastCallAt = 0;
    this.queue = Promise.resolve();
  }

  schedule(fn) {
    this.queue = this.queue.then(async () => {
      const wait = Math.max(0, this.lastCallAt + this.minIntervalMs - this.now());
      if (wait > 0) await delay(wait);
      try {
        return await fn();
      } finally {
        this.lastCallAt = this.now();
      }
    });
    return this.queue;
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
