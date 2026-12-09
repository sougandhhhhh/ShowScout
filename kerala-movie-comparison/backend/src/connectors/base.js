import { feedItemSchema } from '../../../shared/schemas/index.js';
import logger from '../lib/logger.js';

export class ConnectorError extends Error {
  constructor(stage, message, { cause, detail } = {}) {
    super(message);
    this.name = 'ConnectorError';
    this.stage = stage;
    this.detail = detail || cause?.message || null;
  }
}

/**
 * Provider adapter contract.
 *
 * Every connector (BookMyShow, District, or a future authorized partner)
 * implements `retrieveRaw`, `validateItem` and `toFeedItem`. The ingestion and
 * comparison layers depend only on `collect()` output, so a new provider can be
 * added without touching the database schema or the frontend.
 */
export class BaseConnector {
  constructor({ code, name, method, config, logger: customLogger } = {}) {
    this.code = code;
    this.name = name;
    this.method = method;
    this.config = config;
    this.log = customLogger || logger;
  }

  /** @returns {Promise<{items: unknown[], source: string, collectedAt: string, isDemo: boolean}>} */
  async retrieveRaw() {
    throw new Error('retrieveRaw() must be implemented by the connector');
  }

  /** Provider-specific field aliasing before shared validation. */
  toFeedItem(raw) {
    return raw;
  }

  /** Validates one raw item; throws with a readable message when unusable. */
  validateItem(raw) {
    const parsed = feedItemSchema.safeParse(this.toFeedItem(raw));
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new Error(`${issue.path.join('.') || 'item'}: ${issue.message}`);
    }
    return parsed.data;
  }

  /** Provider-specific normalization into the shared show shape. */
  normalizeItem(item) {
    return this.buildShows(item);
  }

  // Provided by the concrete connector (imports buildShows).
  buildShows() {
    throw new Error('buildShows() must be implemented by the connector');
  }

  /**
   * Full collection: retrieve -> validate -> normalize.
   * Individual invalid rows are recorded and skipped; a retrieval failure
   * aborts the whole run (recorded by the collection service).
   */
  async collect() {
    this.log.info('connector.retrieve.start', { platform: this.code, method: this.method });

    let raw;
    try {
      raw = await this.retrieveRaw();
    } catch (error) {
      throw new ConnectorError('fetch', error.message, { detail: error.stack });
    }

    if (!Array.isArray(raw.items)) {
      throw new ConnectorError('fetch', 'Retrieved payload has no items array');
    }

    const errors = Array.isArray(raw.errors) ? [...raw.errors] : [];
    const shows = [];
    let validRows = 0;

    for (let index = 0; index < raw.items.length; index += 1) {
      const rawItem = raw.items[index];
      let item;
      try {
        item = this.validateItem(rawItem);
        validRows += 1;
      } catch (error) {
        errors.push({
          stage: 'validate',
          message: `Row ${index} rejected: ${error.message}`,
          detail: typeof rawItem === 'object' ? JSON.stringify(rawItem).slice(0, 800) : String(rawItem).slice(0, 800),
        });
        continue;
      }

      try {
        shows.push(...this.normalizeItem(item));
      } catch (error) {
        errors.push({
          stage: 'normalize',
          message: `Row ${index} could not be normalized: ${error.message}`,
          detail: JSON.stringify(item).slice(0, 800),
        });
      }
    }

    if (!validRows && raw.items.length) {
      throw new ConnectorError('validate', 'No valid rows in the retrieved payload', {
        detail: errors.slice(0, 3).map((entry) => entry.message).join('; '),
      });
    }

    this.log.info('connector.retrieve.done', {
      platform: this.code,
      rows: raw.items.length,
      shows: shows.length,
      errors: errors.length,
      source: raw.source,
    });

    return {
      shows,
      errors,
      source: raw.source,
      collectedAt: raw.collectedAt,
      isDemo: Boolean(raw.isDemo),
      theatres: raw.theatres || [],
      warnings: raw.warnings || [],
      structuredWarnings: raw.structuredWarnings || [],
      unmappedFormats: raw.unmappedFormats || [],
      unassignedDistricts: raw.unassignedDistricts || [],
      hubResults: raw.hubResults || [],
      hubsReport: raw.hubsReport || null,
      robotsPreflight: raw.robotsPreflight || null,
      httpStats: raw.httpStats || null,
      timing: raw.timing || null,
      stats: raw.stats || null,
      report: raw.report || null,
    };
  }
}
