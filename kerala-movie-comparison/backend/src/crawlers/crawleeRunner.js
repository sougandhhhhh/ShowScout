import { assertSafeUrl } from '../lib/http.js';
import logger from '../lib/logger.js';

/**
 * Multi-page authorized crawl through Crawlee's PlaywrightCrawler.
 *
 * Crawlee is an optional dependency. It is only loaded when a connector asks
 * for `crawlee` mode, keeping the API lightweight for feed-based deployments.
 * The crawler honours `maxConcurrency` and `maxRequestsPerMinute` so the
 * provider's published limits are respected, and it never attempts to solve
 * CAPTCHAs or evade bot protection.
 */
export async function crawlPages(urls, { waitSelector = '', maxConcurrency = 1, maxRequestsPerMinute = 12 } = {}) {
  urls.forEach(assertSafeUrl);

  let playwrightModule;
  let crawleeModule;
  try {
    playwrightModule = await import('playwright');
    crawleeModule = await import('crawlee');
  } catch {
    throw new Error('Crawlee/Playwright are not installed. Run `npm install crawlee playwright` in backend/.');
  }

  const { PlaywrightCrawler } = crawleeModule;
  const results = [];

  const crawler = new PlaywrightCrawler({
    launchContext: { launchOptions: { headless: true } },
    maxConcurrency,
    maxRequestsPerMinute,
    requestHandlerTimeoutSecs: 60,
    async requestHandler({ page, request }) {
      if (waitSelector) await page.waitForSelector(waitSelector, { timeout: 20000 });
      results.push({ url: request.url, html: await page.content() });
    },
  });

  await crawler.run(urls);
  logger.info('crawler.crawlee.done', { pages: results.length });
  return results;
}
