import { Router } from 'express';
import { getDb } from '../database/index.js';
import { platformDifferences } from '../comparison/differences.js';
import { asyncHandler } from '../middleware/errors.js';

const router = Router();

router.get(
  '/platform-differences',
  asyncHandler((req, res) => {
    res.json(platformDifferences(getDb(), req.query));
  }),
);

export default router;
