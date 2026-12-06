import { fetchWithTimeout } from '../lib/http.js';
import logger from '../lib/logger.js';

/**
 * Robots.txt parser, preflight verifier, and URL guard for live collectors.
 *
 * A collection run re-reads the target origin's robots.txt fresh at the start
 * of every run (never trusting an old cache for preflight). If robots.txt
 * cannot be verified (non-200 or unreadable), preflight fails so the caller
 * stops and reports rather than scraping blind.
 */

const CACHE_TTL_MS = 60 * 60 * 1000;
const cache = new Map();

/** Parses robots.txt into groups of { agents, rules } plus sitemaps and crawlDelay. */
export function parseRobots(text) {
  const groups = [];
  const sitemaps = [];
  let current = null;
  let expectAgents = true;

  for (const rawLine of String(text ?? '').split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;

    const separator = line.indexOf(':');
    if (separator < 0) continue;
    const directive = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();

    if (directive === 'sitemap') {
      if (value) sitemaps.push(value);
      continue;
    }

    if (directive === 'user-agent') {
      if (!current || !expectAgents) {
        current = { agents: [], rules: [], crawlDelay: null };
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
    } else if (directive === 'crawl-delay') {
      const parsed = Number.parseFloat(value);
      if (Number.isFinite(parsed) && parsed >= 0) current.crawlDelay = parsed;
    }
  }

  // Attach sitemaps non-enumerably on array for callers, plus return helper metadata via extractRobotsMeta.
  Object.defineProperty(groups, 'sitemaps', { value: sitemaps, enumerable: false });
  return groups;
}

export function extractRobotsMetadata(text, userAgent = '*') {
  const groups = parseRobots(text);
  const ua = String(userAgent || '*').toLowerCase();
  const exact = groups.filter((group) => group.agents.some((agent) => agent !== '*' && ua.includes(agent)));
  const chosen = exact.length ? exact : groups.filter((group) => group.agents.includes('*'));
  const rules = chosen.flatMap((group) => group.rules);
  const crawlDelays = chosen.map((g) => g.crawlDelay).filter((v) => v !== null && Number.isFinite(v));
  const crawlDelay = crawlDelays.length ? Math.max(...crawlDelays) : null;
  return {
    groups,
    rules,
    sitemaps: groups.sitemaps || [],
    crawlDelay,
  };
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
 * @returns {Promise<{origin: string, url: string, status: number|null, rules: object[], sitemaps: string[], crawlDelay: number|null, error: string|null, fetchedAt: string, rawText: string}>}
 */
export async function loadRobots(origin, { timeoutMs = 10000, userAgent = '', forceRefresh = false, fetcher } = {}) {
  const key = String(origin);
  if (!forceRefresh) {
    const cached = cache.get(key);
    if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) return cached.entry;
  }

  const url = new URL('/robots.txt', key).toString();
  let entry;
  try {
    const response = fetcher
      ? await fetcher(url, { headers: userAgent ? { 'user-agent': userAgent } : {} })
      : await fetchWithTimeout(url, {
          timeoutMs,
          headers: userAgent ? { 'user-agent': userAgent } : {},
        });
    const text = response.ok ? await response.text() : '';
    const meta = extractRobotsMetadata(text, userAgent || '*');
    entry = {
      origin: key,
      url,
      status: response.status,
      rules: meta.rules,
      sitemaps: meta.sitemaps,
      crawlDelay: meta.crawlDelay,
      rawText: text,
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
      sitemaps: [],
      crawlDelay: null,
      rawText: '',
      error: error.message,
      fetchedAt: new Date().toISOString(),
    };
    logger.warn('robots.unreadable', { url, message: error.message });
  }

  cache.set(key, { entry, cachedAt: Date.now() });
  return entry;
}

/**
 * Mandatory preflight check for District collection.
 * Always fetches robots.txt fresh, verifies HTTP 200, and verifies public listing paths are allowed.
 */
export async function preflightRobots(
  origin,
  { timeoutMs = 15000, userAgent = '', probePaths = ['/movies/cinemas-in-kochi'], fetcher } = {},
) {
  const entry = await loadRobots(origin, { timeoutMs, userAgent, forceRefresh: true, fetcher });
  if (entry.error || entry.status !== 200 || !entry.rawText) {
    return {
      ok: false,
      ...entry,
      reason: entry.error || `robots.txt preflight failed (status ${entry.status ?? 'none'})`,
    };
  }

  const blockedProbe = probePaths.find((p) => !isPathAllowed(new URL(p, origin).toString(), entry.rules));
  if (blockedProbe) {
    return {
      ok: false,
      ...entry,
      reason: `robots.txt disallows required public path ${blockedProbe}`,
    };
  }

  return {
    ok: true,
    ...entry,
    reason: 'robots.txt verified (HTTP 200, public /movies paths allowed)',
  };
}

/** Throws when robots.txt disallows the URL. */
export function assertRobotsAllowed(url, robots) {
  if (!robots) return;
  if (!isPathAllowed(url, robots.rules || [])) {
    const parsed = new URL(url, 'https://example.invalid');
    throw new Error(`robots.txt disallows ${parsed.pathname}${parsed.search} for this user agent`);
  }
}

export function clearRobotsCache() {
  cache.clear();
}
