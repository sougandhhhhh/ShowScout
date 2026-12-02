import { Router } from 'express';
import { getDb } from '../database/index.js';
import { listMovies, movieTotals } from '../comparison/movies.js';
import { asyncHandler } from '../middleware/errors.js';

const router = Router();

router.get(
  '/movies',
  asyncHandler((req, res) => {
    const data = listMovies(getDb(), req.query);
    res.json({ ...data, totals: movieTotals(getDb()) });
  }),
);

export default router;
