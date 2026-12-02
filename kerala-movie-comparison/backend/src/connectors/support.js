import { fetchHtml } from '../lib/http.js';
import { extractRowsFromHtml, groupExtractedRows } from '../crawlers/htmlExtract.js';
import { renderHtml } from '../crawlers/browserRender.js';
import { crawlPages } from '../crawlers/crawleeRunner.js';

/**
 * Copies provider-specific field names onto the shared feed shape.
 * Unknown fields are dropped so a provider cannot inject arbitrary columns.
 */
export function applyFieldAliases(raw, aliases) {
  if (raw === null || typeof raw !== 'object') return raw;
  const mapped = { ...raw };
  for (const [canonical, candidates] of Object.entries(aliases)) {
    if (mapped[canonical] !== undefined && mapped[canonical] !== null && mapped[canonical] !== '') continue;
    for (const candidate of candidates) {
      if (raw[candidate] !== undefined && raw[candidate] !== null && raw[candidate] !== '') {
        mapped[canonical] = raw[candidate];
        break;
      }
    }
  }
  if (Array.isArray(raw.shows) && !Array.isArray(mapped.showtimes)) {
    mapped.showtimes = raw.shows.map((slot) => ({
      time: slot.time ?? slot.showTime,
      price: slot.price ?? slot.cost ?? null,
      availability: slot.availability ?? null,
      bookingUrl: slot.bookingUrl ?? slot.url ?? null,
    }));
  }
  return mapped;
}

/** Authorized static HTML -> feed items (Cheerio). */
export async function feedFromStaticHtml({ url, rowSelector, timeoutMs, retries, rateLimitMs }) {
  if (!url) throw new Error('No HTML URL configured for this connector.');
  if (!rowSelector) throw new Error('No row selector configured for this connector (HTML extraction requires one).');
  if (rateLimitMs) await new Promise((resolve) => setTimeout(resolve, rateLimitMs));
  const html = await fetchHtml(url, { timeoutMs, retries });
  const rows = extractRowsFromHtml(html, { rowSelector });
  if (!rows.length) throw new Error('HTML extraction produced no rows for the configured selector.');
  return { items: groupExtractedRows(rows), source: url, collectedAt: new Date().toISOString(), isDemo: false };
}

/** Authorized JS-rendered page -> feed items (Playwright). */
export async function feedFromBrowser({ url, rowSelector, waitSelector, timeoutMs, rateLimitMs }) {
  if (!url) throw new Error('No browser URL configured for this connector.');
  const html = await renderHtml(url, { waitSelector, timeoutMs, rateLimitMs });
  const rows = extractRowsFromHtml(html, { rowSelector });
  if (!rows.length) throw new Error('Rendered HTML produced no rows for the configured selector.');
  return { items: groupExtractedRows(rows), source: url, collectedAt: new Date().toISOString(), isDemo: false };
}

/** Authorized multi-page crawl -> feed items (Crawlee). */
export async function feedFromCrawlee({ urls, rowSelector, waitSelector, maxConcurrency, maxRequestsPerMinute }) {
  const list = (urls || []).filter(Boolean);
  if (!list.length) throw new Error('No authorized crawl URLs configured for this connector.');
  const pages = await crawlPages(list, { waitSelector, maxConcurrency, maxRequestsPerMinute });
  const items = [];
  for (const page of pages) {
    items.push(...groupExtractedRows(extractRowsFromHtml(page.html, { rowSelector })));
  }
  if (!items.length) throw new Error('Crawlee run produced no rows for the configured selector.');
  return { items, source: list.join(', '), collectedAt: new Date().toISOString(), isDemo: false };
}
