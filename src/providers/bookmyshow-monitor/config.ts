import type { BmsConfig, BmsMethod } from './types';

export const MIN_REFRESH_INTERVAL_SEC = 60;
export const DEFAULT_REFRESH_INTERVAL_SEC = 900; // 15 minutes

function parseBoolean(value: string | undefined, fallback = false): boolean {
  if (value === undefined || value === null || value.trim() === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
}

/** Parses duration strings such as "15m", "900", "900s", "2h" into seconds (>= 60). */
export function parseRefreshIntervalSec(raw: string | undefined, fallback = DEFAULT_REFRESH_INTERVAL_SEC): number {
  if (!raw || !raw.trim()) return fallback;
  const clean = raw.trim().toLowerCase();
  const match = /^(\d+(?:\.\d+)?)\s*(ms|s|m|h)?$/.exec(clean);
  if (!match) return fallback;
  const num = Number.parseFloat(match[1]);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  const unit = match[2] || 's';
  const seconds =
    unit === 'ms' ? Math.round(num / 1000) :
    unit === 'm' ? Math.round(num * 60) :
    unit === 'h' ? Math.round(num * 3600) :
    Math.round(num);
  return Math.max(MIN_REFRESH_INTERVAL_SEC, seconds);
}

function parseMethod(raw: string | undefined, enabled: boolean, apiUrl: string): BmsMethod {
  if (!enabled) return 'disabled';
  const clean = (raw || '').trim().toLowerCase();
  if (clean === 'monitor_api' || clean === 'monitor' || clean === 'api') return 'monitor_api';
  if (clean === 'feed' || clean === 'json') return 'feed';
  if (clean === 'manual') return 'manual';
  if (clean === 'disabled' || clean === 'off') return 'disabled';
  return apiUrl ? 'monitor_api' : 'manual';
}

export function loadBmsConfig(env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {}): BmsConfig {
  const enabled = parseBoolean(env.BMS_ENABLED, false);
  const apiUrl = (env.BMS_API_URL || env.BMS_MONITOR_URL || env.BMS_FEED_URL || '').trim().replace(/\/+$/, '');
  const apiKey = (env.BMS_API_KEY || env.BMS_API_TOKEN || '').trim();
  const method = parseMethod(env.BMS_METHOD, enabled, apiUrl);
  const refreshIntervalSec = parseRefreshIntervalSec(env.BMS_REFRESH_INTERVAL, DEFAULT_REFRESH_INTERVAL_SEC);
  const timeoutMsRaw = Number.parseInt(env.BMS_TIMEOUT_MS || '', 10);
  const retriesRaw = Number.parseInt(env.BMS_MAX_RETRIES || '', 10);

  return {
    enabled,
    method,
    apiUrl,
    apiKey,
    refreshIntervalSec,
    timeoutMs: Number.isFinite(timeoutMsRaw) && timeoutMsRaw >= 1000 ? timeoutMsRaw : 15000,
    maxRetries: Number.isFinite(retriesRaw) && retriesRaw >= 0 ? Math.min(5, retriesRaw) : 3,
    retryBaseDelayMs: 500,
  };
}
