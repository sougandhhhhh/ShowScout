import { Router } from 'express';
import { getDb } from '../database/index.js';
import { listTheatres, theatreCoverageByCity, theatreTotals } from '../comparison/theatres.js';
import { asyncHandler } from '../middleware/errors.js';

const router = Router();

router.get(
  '/theatres',
  asyncHandler((req, res) => {
    const data = listTheatres(getDb(), req.query);
    res.json({ ...data, totals: theatreTotals(getDb()) });
  }),
);

router.get(
  '/theatres/comparison',
  asyncHandler((req, res) => {
    const database = getDb();
    const data = listTheatres(database, req.query);
    res.json({
      ...data,
      totals: theatreTotals(database),
      coverageByCity: theatreCoverageByCity(database),
    });
  }),
);

export default router;
