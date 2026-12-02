import { Router } from 'express';
import { getDb } from '../database/index.js';
import { getSettings } from '../services/settings.js';
import { datasetNames } from '../exports/datasets.js';
import { asyncHandler } from '../middleware/errors.js';
import config from '../config/index.js';
import * as scheduler from '../scheduler/index.js';

const router = Router();

router.get('/health', (req, res) => {
  const database = getDb();
  const runs = database.prepare('SELECT COUNT(*) AS count FROM collection_runs').get().count;
  res.json({
    status: 'ok',
    uptimeSeconds: Math.round(process.uptime()),
    dataMode: getSettings(database).demoMode ? 'demo' : 'live',
    collectionRuns: runs,
    scheduler: { paused: getSettings(database).schedulerPaused, nextRunAt: scheduler.state().nextRunAt },
  });
});

router.get(
  '/meta',
  asyncHandler((req, res) => {
    const database = getDb();
    const settings = getSettings(database);
    const districts = database
      .prepare(
        `SELECT d.name AS district, c.name AS city FROM districts d
         LEFT JOIN cities c ON c.district_id = d.id ORDER BY d.name, c.name`,
      )
      .all()
      .reduce((accumulator, row) => {
        const entry = accumulator.find((item) => item.district === row.district);
        if (entry) {
          if (row.city) entry.cities.push(row.city);
        } else {
          accumulator.push({ district: row.district, cities: row.city ? [row.city] : [] });
        }
        return accumulator;
      }, []);

    const languages = database
      .prepare("SELECT DISTINCT language FROM showtimes WHERE language IS NOT NULL ORDER BY language")
      .all()
      .map((row) => row.language);
    const formats = database
      .prepare("SELECT DISTINCT format FROM showtimes WHERE format IS NOT NULL ORDER BY format")
      .all()
      .map((row) => row.format);

    res.json({
      state: 'Kerala',
      districts,
      languages,
      formats,
      platforms: [
        { code: 'bms', name: 'BookMyShow' },
        { code: 'district', name: 'District by Zomato' },
      ],
      dataMode: settings.demoMode ? 'demo' : 'live',
      dataNotice:
        settings.demoMode
          ? 'DEMO DATA — fictional fixtures. No live BookMyShow or District listing is shown.'
          : 'LIVE DATA — District public listings are collected automatically; BookMyShow data is added through the manual import.',
      datasets: datasetNames,
      scheduler: scheduler.state(),
      timezone: config.collection.timezone,
    });
  }),
);

export default router;
