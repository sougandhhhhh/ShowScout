import { BaseConnector } from '../base.js';
import bmsConfig from './config.js';
import { normalizeItem, toFeedItem } from './normalize.js';
import { validateBmsItem } from './validate.js';
import { loadDemoFeed } from '../../crawlers/demoFeed.js';
import { loadJsonFeed } from '../../crawlers/jsonFeed.js';
import { feedFromStaticHtml, feedFromBrowser, feedFromCrawlee } from '../support.js';
import { collectBmsLive } from '../../crawlers/bmsLive.js';
import { collectBmsKeralaAllDistricts } from '../../crawlers/bmsKeralaScraper.js';
import { collectBmsMonitor } from '../../crawlers/bmsMonitor.js';
import logger from '../../lib/logger.js';
import config from '../../config/index.js';

export class BmsConnector extends BaseConnector {
  constructor({ method = bmsConfig.method } = {}) {
    super({
      code: 'bms',
      name: bmsConfig.platformName,
      method,
      config: bmsConfig,
      logger: {
        info: (event, fields) => logger.info(event, { platform: 'bms', ...fields }),
        warn: (event, fields) => logger.warn(event, { platform: 'bms', ...fields }),
        error: (event, fields) => logger.error(event, { platform: 'bms', ...fields }),
        debug: (event, fields) => logger.debug(event, { platform: 'bms', ...fields }),
      },
    });
  }

  get isDemo() {
    return this.method === 'demo';
  }

  async retrieveRaw() {
    switch (this.method) {
      case 'demo':
        return loadDemoFeed({ file: bmsConfig.feedFile, platform: 'bms' });
      case 'live':
        // Runs 14-district BMS discovery + theatre/showtime collector cleanly, respecting robots & Cloudflare challenges.
        return collectBmsKeralaAllDistricts({
          districts: bmsConfig.liveCities,
          maxMoviesPerDistrict: bmsConfig.liveMaxMoviesPerCity,
          maxCinemasPerDistrict: bmsConfig.liveMaxCinemasPerCity,
          dateWindowDays: bmsConfig.liveDateWindowDays,
          timeoutMs: bmsConfig.requestTimeoutMs,
          rateLimitMs: bmsConfig.liveDelayMs,
          userAgent: bmsConfig.userAgent,
        });
      case 'monitor_api':
        return collectBmsMonitor({
          apiUrl: bmsConfig.apiUrl,
          apiKey: bmsConfig.apiKey,
          timeoutMs: bmsConfig.requestTimeoutMs,
          maxRetries: bmsConfig.maxRetries,
        });
      case 'json':
        return loadJsonFeed({
          feedUrl: bmsConfig.feedUrl,
          feedFile: bmsConfig.feedUrl ? null : bmsConfig.feedFile,
          apiKey: bmsConfig.apiKey,
          timeoutMs: bmsConfig.requestTimeoutMs,
          retries: bmsConfig.maxRetries,
          platform: 'bms',
        });
      case 'html':
        return feedFromStaticHtml({
          url: bmsConfig.htmlUrl,
          rowSelector: bmsConfig.htmlSelector,
          timeoutMs: bmsConfig.requestTimeoutMs,
          retries: bmsConfig.maxRetries,
          rateLimitMs: bmsConfig.rateLimitMs,
        });
      case 'browser':
        return feedFromBrowser({
          url: bmsConfig.browserUrl,
          rowSelector: bmsConfig.htmlSelector,
          waitSelector: bmsConfig.browserWaitSelector,
          timeoutMs: bmsConfig.requestTimeoutMs,
          rateLimitMs: bmsConfig.rateLimitMs,
        });
      case 'crawlee':
        return feedFromCrawlee({
          urls: (process.env.BMS_CRAWL_URLS || '').split(',').map((value) => value.trim()),
          rowSelector: bmsConfig.htmlSelector,
          waitSelector: bmsConfig.browserWaitSelector,
          maxConcurrency: config.connectors.bms.maxConcurrency || 1,
        });
      default:
        throw new Error(
          `Unsupported BMS_METHOD "${this.method}". Use monitor_api, live, demo, json, html, browser or crawlee.`,
        );
    }
  }

  toFeedItem(raw) {
    return toFeedItem(raw);
  }

  validateItem(raw) {
    return validateBmsItem(this.toFeedItem(raw));
  }

  buildShows(item) {
    return normalizeItem(item);
  }
}

export function createBmsConnector(options) {
  return new BmsConnector(options);
}

export default BmsConnector;
