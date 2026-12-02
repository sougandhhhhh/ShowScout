import { Router } from 'express';
import { getDb } from '../database/index.js';
import {
  compareShowtimes,
  listShowtimes,
  showtimeMismatches,
  showtimeStatusCounts,
} from '../comparison/showtimes.js';
import { asyncHandler } from '../middleware/errors.js';

const router = Router();

router.get(
  '/showtimes',
  asyncHandler((req, res) => {
    res.json(listShowtimes(getDb(), req.query));
  }),
);

router.get(
  '/showtimes/comparison',
  asyncHandler((req, res) => {
    const database = getDb();
    res.json({
      ...compareShowtimes(database, req.query),
      counts: showtimeStatusCounts(database, req.query),
    });
  }),
);

router.get(
  '/showtimes/mismatches',
  asyncHandler((req, res) => {
    res.json({ items: showtimeMismatches(getDb(), req.query) });
  }),
);

export default router;
