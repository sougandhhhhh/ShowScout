import fs from 'node:fs/promises';
import path from 'node:path';
import { fetchJson } from '../lib/http.js';

/**
 * Authorized JSON retrieval.
 *
 * `feedUrl` is an endpoint the operator is licensed to call (partner API or
 * self-hosted export). `feedFile` is a local export in the same shape. Nothing
 * is guessed: with neither configured the connector refuses to run.
 */
export async function loadJsonFeed({
  feedUrl,
  feedFile,
  apiKey = '',
  timeoutMs = 20000,
  retries = 3,
  platform = 'unknown',
}) {
  if (feedUrl) {
    const headers = apiKey ? { authorization: `Bearer ${apiKey}` } : {};
    const payload = await fetchJson(feedUrl, { timeoutMs, headers, retries });
    const rows = Array.isArray(payload) ? { items: payload } : payload;
    return {
      platform,
      source: rows.source || feedUrl,
      collectedAt: rows.collectedAt || new Date().toISOString(),
      items: rows.items || [],
      isDemo: false,
    };
  }

  if (feedFile) {
    const absolute = path.resolve(feedFile);
    const text = await fs.readFile(absolute, 'utf8');
    const payload = JSON.parse(text);
    const rows = Array.isArray(payload) ? { items: payload } : payload;
    return {
      platform,
      source: rows.source || `file:${path.basename(absolute)}`,
      collectedAt: rows.collectedAt || new Date().toISOString(),
      items: rows.items || [],
      isDemo: false,
    };
  }

  throw new Error(
    `No authorized JSON source configured for ${platform}. Set ${platform.toUpperCase()}_FEED_URL or ${platform.toUpperCase()}_FEED_FILE.`,
  );
}
