import { assertSafeUrl } from '../lib/http.js';
import logger from '../lib/logger.js';

/**
 * Authorized JavaScript-rendered retrieval via Playwright.
 *
 * Playwright is an optional dependency: it is only imported when a connector is
 * configured with method `browser`, so the API runs without browser binaries.
 * No CAPTCHA solving, stealth plugins, fingerprint spoofing or auth bypass.
 */
export async function renderHtml(url, { waitSelector = '', timeoutMs = 20000, rateLimitMs = 0 } = {}) {
  assertSafeUrl(url);

  let playwright;
  try {
    playwright = await import('playwright');
  } catch {
    throw new Error(
      'Playwright is not installed. Run `npm install playwright && npx playwright install chromium` in backend/, then retry.',
    );
  }

  if (rateLimitMs > 0) await new Promise((resolve) => setTimeout(resolve, rateLimitMs));

  const browser = await playwright.chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({
      userAgent: 'KeralaMovieComparison/1.0 (+authorized data collection)',
      viewport: { width: 1366, height: 900 },
    });
    const page = await context.newPage();
    page.setDefaultTimeout(timeoutMs);
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
    if (response && !response.ok()) {
      throw new Error(`Rendered page responded ${response.status()}`);
    }
    if (waitSelector) await page.waitForSelector(waitSelector, { timeout: timeoutMs });
    const html = await page.content();
    logger.info('crawler.browser.rendered', { url, bytes: html.length });
    return html;
  } finally {
    await browser.close();
  }
}
