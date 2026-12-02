import { Router } from 'express';
import { getDb } from '../database/index.js';
import { buildDataset, datasetNames } from '../exports/datasets.js';
import { csvFilename, toCsv, toXlsx } from '../exports/serializers.js';
import { asyncHandler } from '../middleware/errors.js';

const router = Router();

router.get(
  '/export/:dataset',
  asyncHandler(async (req, res) => {
    const dataset = String(req.params.dataset || '');
    if (!datasetNames.includes(dataset)) {
      return res.status(400).json({
        error: 'validation_error',
        message: `Unknown dataset "${dataset}". Choose one of: ${datasetNames.join(', ')}`,
      });
    }
    const format = String(req.query.format || 'csv').toLowerCase();
    if (!['csv', 'xlsx'].includes(format)) {
      return res.status(400).json({ error: 'validation_error', message: 'format must be csv or xlsx' });
    }
    const { format: _ignored, ...query } = req.query;
    const data = await buildDataset(dataset, query, getDb());

    if (!data.rows.length) {
      return res.status(404).json({ error: 'empty_export', message: 'No rows match the selected filters.' });
    }

    if (format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${csvFilename(dataset)}"`);
      return res.send(toCsv(data));
    }

    const buffer = await toXlsx(data);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${csvFilename(dataset).replace(/\.csv$/, '.xlsx')}"`);
    return res.send(buffer);
  }),
);

export default router;
