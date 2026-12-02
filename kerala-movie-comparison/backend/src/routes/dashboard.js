import { Router } from 'express';
import { getDb } from '../database/index.js';
import { dashboardSummary } from '../comparison/summary.js';
import { asyncHandler } from '../middleware/errors.js';
import * as scheduler from '../scheduler/index.js';

const router = Router();

router.get(
  '/dashboard/summary',
  asyncHandler((req, res) => {
    res.json(dashboardSummary(getDb(), { scheduler }));
  }),
);

export default router;
