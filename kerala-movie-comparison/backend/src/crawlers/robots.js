import { fetchWithTimeout } from '../lib/http.js';
import logger from '../lib/logger.js';

/**
 * Minimal robots.txt support for the live collectors.
 *
 * A collection run first reads the provider's robots.txt and refuses any URL
 * that its group disallows. Nothing is cached beyond an hour, and a robots.txt
 * that cannot be read is treated as "no rules" but is flagged on the run so the
 * operator can see it.
 */

const CACHE_TTL_MS = 60 * 60 * 1000;
const cache = new Map();

/** Parses robots.txt into groups of { agents, rules }. */
export function parseRobots(text) {
  const groups = [];
  let current = null;
  let expectAgents = true;

  for (const rawLine of String(text ?? '').split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;

    const separator = line.indexOf(':');
    if (separator < 0) continue;
    const directive = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();

    if (directive === 'user-agent') {
      if (!current || !expectAgents) {
        current = { agents: [], rules: [] };
        groups.push(current);
        expectAgents = true;
      }
      if (value) current.agents.push(value.toLowerCase());
      continue;
    }

    if (!current) continue;
    expectAgents = false;
    if (directive === 'allow' || directive === 'disallow') {
      if (!value) continue;
      current.rules.push({ allow: directive === 'allow', path: value });
    }
  }

  return groups;
}

/** Rules that apply to a specific user agent (exact group wins, else `*`). */
export function rulesForUserAgent(groups, userAgent = '*') {
  const ua = String(userAgent || '*').toLowerCase();
  const exact = groups.filter((group) => group.agents.some((agent) => agent !== '*' && ua.includes(agent)));
  const chosen = exact.length ? exact : groups.filter((group) => group.agents.includes('*'));
  return chosen.flatMap((group) => group.rules);
}

/** Longest-match robots evaluation for a path (supports `*` and trailing `$`). */
export function isPathAllowed(target, rules) {
  const url = new URL(target, 'https://example.invalid');
  const path = `${url.pathname}${url.search}`;

  const matches = (pattern) => {
    const endAnchored = pattern.endsWith('$');
    const body = endAnchored ? pattern.slice(0, -1) : pattern;
    const escaped = body.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    const source = endAnchored ? `^${escaped}$` : `^${escaped}`;
    try {
      return new RegExp(source).test(path);
    } catch {
      return false;
    }
  };

  let best = null;
  for (const rule of rules) {
    if (!matches(rule.path)) continue;
    const specificity = rule.path.replace(/\$$/, '').replace(/\*/g, '').length;
    if (!best || specificity > best.specificity || (specificity === best.specificity && rule.allow)) {
      best = { allow: rule.allow, specificity };
    }
  }
  return best ? best.allow : true;
}

/**
 * Loads and caches robots.txt for an origin.
 * @returns {Promise<{origin: string, url: string, status: number|null, rules: object[], error: string|null, fetchedAt: string}>}
 */
export async function loadRobots(origin, { timeoutMs = 10000, userAgent = '' } = {}) {
  const key = String(origin);
  const cached = cache.get(key);
  if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) return cached.entry;

  const url = new URL('/robots.txt', key).toString();
  let entry;
  try {
    const response = await fetchWithTimeout(url, {
      timeoutMs,
      headers: userAgent ? { 'user-agent': userAgent } : {},
    });
    const text = response.ok ? await response.text() : '';
    const groups = parseRobots(text);
    entry = {
      origin: key,
      url,
      status: response.status,
      rules: rulesForUserAgent(groups, userAgent || '*'),
      error: response.ok ? null : `robots.txt responded ${response.status}`,
      fetchedAt: new Date().toISOString(),
    };
    if (!response.ok) logger.warn('robots.unavailable', { url, status: response.status });
  } catch (error) {
    entry = {
      origin: key,
      url,
      status: null,
      rules: [],
      error: error.message,
      fetchedAt: new Date().toISOString(),
    };
    logger.warn('robots.unreadable', { url, message: error.message });
  }

  cache.set(key, { entry, cachedAt: Date.now() });
  return entry;
}

/** Throws when robots.txt disallows the URL. */
export function assertRobotsAllowed(url, robots) {
  if (!robots) return;
  if (!isPathAllowed(url, robots.rules || [])) {
    throw new Error(`robots.txt disallows ${new URL(url).pathname} for this user agent`);
  }
}

export function clearRobotsCache() {
  cache.clear();
}
