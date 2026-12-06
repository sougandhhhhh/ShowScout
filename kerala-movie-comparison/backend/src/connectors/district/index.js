import { BaseConnector } from '../base.js';
import districtConfig from './config.js';
import { normalizeItem, toFeedItem } from './normalize.js';
import { validateDistrictItem } from './validate.js';
import { loadDemoFeed } from '../../crawlers/demoFeed.js';
import { loadJsonFeed } from '../../crawlers/jsonFeed.js';
import { feedFromStaticHtml, feedFromBrowser, feedFromCrawlee } from '../support.js';
import { collectDistrictLive } from '../../crawlers/districtLive.js';
import logger from '../../lib/logger.js';

export class DistrictConnector extends BaseConnector {
  constructor({ method = districtConfig.method } = {}) {
    super({
      code: 'district',
      name: districtConfig.platformName,
      method,
      config: districtConfig,
      logger: {
        info: (event, fields) => logger.info(event, { platform: 'district', ...fields }),
        warn: (event, fields) => logger.warn(event, { platform: 'district', ...fields }),
        error: (event, fields) => logger.error(event, { platform: 'district', ...fields }),
        debug: (event, fields) => logger.debug(event, { platform: 'district', ...fields }),
      },
    });
  }

  get isDemo() {
    return this.method === 'demo';
  }

  async retrieveRaw() {
    if (this.method === 'live') {
      return collectDistrictLive({
        cities: districtConfig.liveCities,
        maxCinemasPerCity: districtConfig.liveMaxCinemasPerCity,
        dateWindowDays: districtConfig.liveDateWindowDays,
        maxConcurrency: districtConfig.liveMaxConcurrency,
        timeoutMs: districtConfig.requestTimeoutMs,
        rateLimitMs: districtConfig.liveDelayMs,
        userAgent: districtConfig.userAgent,
      });
    }
    switch (this.method) {
      case 'demo':
        return loadDemoFeed({ file: districtConfig.feedFile, platform: 'district' });
      case 'json':
        return loadJsonFeed({
          feedUrl: districtConfig.feedUrl,
          feedFile: districtConfig.feedUrl ? null : districtConfig.feedFile,
          apiKey: districtConfig.apiKey,
          timeoutMs: districtConfig.requestTimeoutMs,
          retries: districtConfig.maxRetries,
          platform: 'district',
        });
      case 'html':
        return feedFromStaticHtml({
          url: districtConfig.htmlUrl,
          rowSelector: districtConfig.htmlSelector,
          timeoutMs: districtConfig.requestTimeoutMs,
          retries: districtConfig.maxRetries,
          rateLimitMs: districtConfig.rateLimitMs,
        });
      case 'browser':
        return feedFromBrowser({
          url: districtConfig.browserUrl,
          rowSelector: districtConfig.htmlSelector,
          waitSelector: districtConfig.browserWaitSelector,
          timeoutMs: districtConfig.requestTimeoutMs,
          rateLimitMs: districtConfig.rateLimitMs,
        });
      case 'crawlee':
        return feedFromCrawlee({
          urls: (process.env.DISTRICT_CRAWL_URLS || '').split(',').map((value) => value.trim()),
          rowSelector: districtConfig.htmlSelector,
          waitSelector: districtConfig.browserWaitSelector,
          maxConcurrency: 1,
        });
      default:
        throw new Error(
          `Unsupported DISTRICT_METHOD "${this.method}". Use live, demo, json, html, browser or crawlee.`,
        );
    }
  }

  toFeedItem(raw) {
    return toFeedItem(raw);
  }

  validateItem(raw) {
    return validateDistrictItem(this.toFeedItem(raw));
  }

  buildShows(item) {
    return normalizeItem(item);
  }
}

export function createDistrictConnector(options) {
  return new DistrictConnector(options);
}

export default DistrictConnector;
