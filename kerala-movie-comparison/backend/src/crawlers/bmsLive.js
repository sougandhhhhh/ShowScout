import { fetchWithTimeout } from '../lib/http.js';
import { isPathAllowed, loadRobots } from './robots.js';
import bmsConfig from '../connectors/bms/config.js';
import logger from '../lib/logger.js';

/**
 * BookMyShow live retrieval.
 *
 * BookMyShow serves its explore/showtime pages behind a bot challenge: a plain
 * HTTP request receives HTTP 403 with a Cloudflare "Just a moment..." interstitial.
 * This module only *reports* that condition. It does not solve the challenge,
 * rotate proxies, replay browser fingerprints or otherwise circumvent the
 * protection, because the provider is explicitly excluding automated clients.
 *
 * The correct path for BookMyShow data is the manual import (see /api/import),
 * where an operator copies figures they can already see in a normal session.
 */

export const BMS_PUBLIC_URLS = [
  'https://in.bookmyshow.com/explore/movies-kochi',
  'https://in.bookmyshow.com/explore/cinemas-kochi',
];

const CHALLENGE_PATTERNS = [/just a moment/i, /cf-chl/i, /challenge-platform/i, /attention required/i, /enable javascript and cookies/i];

export function looksChallenged(status, body) {
  if (status === 403 || status === 429) return true;
  return CHALLENGE_PATTERNS.some((pattern) => pattern.test(String(body ?? '')));
}

/**
 * Probes one public BookMyShow page and reports whether it is readable.
 * Never retries a block, never treats a challenge page as content.
 */
export async function probeBmsAccess({ timeoutMs = bmsConfig.requestTimeoutMs } = {}) {
  const url = BMS_PUBLIC_URLS[0];
  const checkedAt = new Date().toISOString();
  const robots = await loadRobots('https://in.bookmyshow.com', { timeoutMs, userAgent: bmsConfig.userAgent });

  try {
    const response = await fetchWithTimeout(url, {
      timeoutMs,
      headers: {
        accept: 'text/html,application/xhtml+xml',
        'accept-language': 'en-IN,en;q=0.9',
        'user-agent': bmsConfig.userAgent,
      },
    });
    const body = await response.text();
    const challenged = looksChallenged(response.status, body);
    const structured = !challenged && body.includes('__NEXT_DATA__');

    return {
      available: response.ok && !challenged,
      status: response.status,
      challenged,
      structured,
      robotsAllowed: isPathAllowed(url, robots.rules),
      url,
      detail: challenged
        ? `HTTP ${response.status} bot challenge (the page is not serving listing content to automated clients).`
        : `HTTP ${response.status}${structured ? ' with a structured payload' : ''}.`,
      checkedAt,
    };
  } catch (error) {
    return {
      available: false,
      status: null,
      challenged: false,
      structured: false,
      robotsAllowed: isPathAllowed(url, robots.rules),
      url,
      detail: error.message,
      checkedAt,
    };
  }
}

/** Live BMS retrieval always reports unavailability rather than fabricating rows. */
export async function collectBmsLive(options) {
  const probe = await probeBmsAccess(options);
  logger.warn('bms.live.unavailable', { status: probe.status, challenged: probe.challenged, url: probe.url });

  throw new Error(
    probe.challenged
      ? 'BookMyShow is blocking automated collection (HTTP bot challenge). No data was read and nothing was fabricated. Use the manual import to add BookMyShow figures you can see in a normal browser session.'
      : `BookMyShow did not expose machine-readable showtimes (${probe.detail}). No data was read. Use the manual import instead.`,
  );
}
