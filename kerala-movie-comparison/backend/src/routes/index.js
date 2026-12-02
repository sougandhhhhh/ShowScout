import { Router } from 'express';
import dashboardRoutes from './dashboard.js';
import movieRoutes from './movies.js';
import theatreRoutes from './theatres.js';
import showtimeRoutes from './showtimes.js';
import priceRoutes from './prices.js';
import differenceRoutes from './differences.js';
import collectionRoutes from './collection.js';
import settingsRoutes from './settings.js';
import sourceRoutes from './sources.js';
import exportRoutes from './exports.js';
import metaRoutes from './meta.js';

const router = Router();

router.use(metaRoutes);
router.use(dashboardRoutes);
router.use(movieRoutes);
router.use(theatreRoutes);
router.use(showtimeRoutes);
router.use(priceRoutes);
router.use(differenceRoutes);
router.use(collectionRoutes);
router.use(settingsRoutes);
router.use(sourceRoutes);
router.use(exportRoutes);

export default router;
