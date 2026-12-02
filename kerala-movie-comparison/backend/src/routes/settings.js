import { Router } from 'express';
import { getDb } from '../database/index.js';
import config, { loadKeralaConfig } from '../config/index.js';
import { getSettings, updateSettings } from '../services/settings.js';
import { cityCreateSchema } from '../../../shared/schemas/index.js';
import { aliasCandidates, confirmAlias, createAlias, deleteAlias, listAliases } from '../services/aliases.js';
import { asyncHandler } from '../middleware/errors.js';
import { requireAdmin } from '../middleware/security.js';
import * as scheduler from '../scheduler/index.js';

const router = Router();

function districtTree(database) {
  return database
    .prepare(
      `SELECT d.id AS district_id, d.name AS district, c.id AS city_id, c.name AS city
       FROM districts d LEFT JOIN cities c ON c.district_id = d.id
       ORDER BY d.name ASC, c.name ASC`,
    )
    .all()
    .reduce((accumulator, row) => {
      const entry = accumulator.find((item) => item.name === row.district);
      const target = entry || { id: row.district_id, name: row.district, cities: [] };
      if (!entry) accumulator.push(target);
      if (row.city) target.cities.push({ id: row.city_id, name: row.city });
      return accumulator;
    }, []);
}

function connectorState(settings) {
  const describe = (code) => {
    const cfg = config.connectors[code];
    const method = code === 'bms' ? settings.connectorBmsMethod : settings.connectorDistrictMethod;
    const crawlUrls = (process.env[`${code.toUpperCase()}_CRAWL_URLS`] || '').split(',').filter(Boolean);
    return {
      platform: code,
      name: cfg.name,
      method,
      mode: method === 'demo' ? 'demo' : 'live',
      options: {
        live: true,
        demo: true,
        json: Boolean(cfg.feedUrl || cfg.feedFile),
        html: Boolean(cfg.htmlUrl && cfg.htmlSelector),
        browser: Boolean(cfg.browserUrl && cfg.htmlSelector),
        crawlee: crawlUrls.length > 0,
      },
      details: {
        feedUrlConfigured: Boolean(cfg.feedUrl),
        feedFileConfigured: Boolean(cfg.feedFile),
        apiKeyConfigured: Boolean(cfg.apiKey),
        htmlUrlConfigured: Boolean(cfg.htmlUrl),
        htmlSelectorConfigured: Boolean(cfg.htmlSelector),
        browserUrlConfigured: Boolean(cfg.browserUrl),
        rateLimitMs: cfg.rateLimitMs,
        timeoutMs: cfg.requestTimeoutMs,
        maxRetries: cfg.maxRetries,
      },
    };
  };
  return [describe('bms'), describe('district')];
}

router.get(
  '/settings',
  asyncHandler((req, res) => {
    const database = getDb();
    const settings = getSettings(database);
    res.json({
      settings,
      scheduler: scheduler.state(),
      connectors: connectorState(settings),
      districts: districtTree(database),
      keralaConfigDistricts: loadKeralaConfig().districts.map((district) => district.name),
      security: {
        adminKeyConfigured: Boolean(config.security.adminKey),
        localAdminAllowed: config.security.allowLocalAdmin && config.env !== 'production',
      },
      dataMode: settings.demoMode ? 'demo' : 'live',
    });
  }),
);

router.put(
  '/settings',
  requireAdmin,
  asyncHandler((req, res) => {
    const database = getDb();
    const patch = req.body || {};
    const updated = updateSettings(patch, database);

    for (const [code, methodKey] of [
      ['bms', 'connectorBmsMethod'],
      ['district', 'connectorDistrictMethod'],
    ]) {
      database.prepare('UPDATE platforms SET adapter = ? WHERE code = ?').run(updated[methodKey], code);
    }

    let schedulerState;
    if (patch.schedulerPaused === true) schedulerState = scheduler.pauseScheduler({ database });
    else if (patch.schedulerPaused === false) schedulerState = scheduler.resumeScheduler({ database });
    else if (patch.collectionIntervalHours) schedulerState = scheduler.setIntervalHours(patch.collectionIntervalHours, { database });
    else schedulerState = scheduler.state({ database });

    res.json({ settings: updated, scheduler: schedulerState, connectors: connectorState(updated) });
  }),
);

router.post(
  '/settings/cities',
  requireAdmin,
  asyncHandler((req, res) => {
    const database = getDb();
    const { name, district } = cityCreateSchema.parse(req.body || {});
    const districtRow = database.prepare('SELECT id FROM districts WHERE name = ? COLLATE NOCASE').get(district);
    if (!districtRow) {
      return res.status(400).json({ error: 'validation_error', message: `Unknown district "${district}"` });
    }
    const existing = database
      .prepare('SELECT id FROM cities WHERE name = ? COLLATE NOCASE AND district_id = ?')
      .get(name, districtRow.id);
    if (existing) {
      return res.status(409).json({ error: 'conflict', message: 'That city is already mapped to this district.' });
    }
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const insert = database
      .prepare('INSERT INTO cities (name, slug, district_id) VALUES (?, ?, ?)')
      .run(name, slug, districtRow.id);
    return res.status(201).json({ id: Number(insert.lastInsertRowid), name, district, districts: districtTree(database) });
  }),
);

/* ------------------------------- aliases ---------------------------------- */

router.get(
  '/aliases',
  asyncHandler((req, res) => {
    const kind = req.query.kind === 'movie' ? 'movie' : 'theatre';
    const limit = Math.min(500, Math.max(1, Number.parseInt(req.query.limit, 10) || 100));
    res.json({
      items: listAliases(
        {
          kind,
          pendingOnly: ['1', 'true', 'yes'].includes(String(req.query.pending || '')),
          platform: req.query.platform || null,
          search: req.query.search || null,
          limit,
        },
        getDb(),
      ),
    });
  }),
);

router.get(
  '/aliases/candidates',
  asyncHandler((req, res) => {
    const kind = req.query.kind === 'movie' ? 'movie' : 'theatre';
    res.json({
      items: aliasCandidates(
        {
          kind,
          search: req.query.search || '',
          city: req.query.city || null,
          limit: Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20)),
        },
        getDb(),
      ),
    });
  }),
);

router.post(
  '/aliases',
  requireAdmin,
  asyncHandler((req, res) => {
    const { kind = 'theatre', platform, rawName, targetId, city = null, district = null } = req.body || {};
    if (!['bms', 'district'].includes(platform)) {
      return res.status(400).json({ error: 'validation_error', message: 'platform must be bms or district' });
    }
    if (!rawName || !String(rawName).trim()) {
      return res.status(400).json({ error: 'validation_error', message: 'rawName is required' });
    }
    if (!Number.isInteger(Number(targetId))) {
      return res.status(400).json({ error: 'validation_error', message: 'targetId must be an integer id' });
    }
    const result = createAlias(
      { kind, platform, rawName: String(rawName), targetId: Number(targetId), city, district },
      getDb(),
    );
    return res.status(201).json(result);
  }),
);

router.post(
  '/aliases/confirm',
  requireAdmin,
  asyncHandler((req, res) => {
    const { aliasId, targetId, kind = 'theatre' } = req.body || {};
    if (!Number.isInteger(Number(aliasId)) || !Number.isInteger(Number(targetId))) {
      return res.status(400).json({ error: 'validation_error', message: 'aliasId and targetId are required integers' });
    }
    res.json(confirmAlias({ aliasId: Number(aliasId), targetId: Number(targetId), kind }, getDb()));
  }),
);

router.delete(
  '/aliases/:id',
  requireAdmin,
  asyncHandler((req, res) => {
    const kind = req.query.kind === 'movie' ? 'movie' : 'theatre';
    res.json(deleteAlias({ kind, aliasId: Number(req.params.id) }, getDb()));
  }),
);

export default router;
