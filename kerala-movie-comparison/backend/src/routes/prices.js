import { Router } from 'express';
import { getDb } from '../database/index.js';
import { priceComparison } from '../comparison/prices.js';
import { asyncHandler } from '../middleware/errors.js';

const router = Router();

router.get(
  '/prices/comparison',
  asyncHandler((req, res) => {
    res.json(priceComparison(getDb(), req.query));
  }),
);

export default router;
