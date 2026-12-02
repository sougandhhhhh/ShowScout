import express from 'express';
import cors from 'cors';
import config, { ensureDirectories } from './config/index.js';
import { closeDb, getDb } from './database/index.js';
import { syncKeralaGeography } from './lib/logger.js';
import logger from './lib/logger.js';
import apiRouter from './routes/index.js';
import { errorHandler, notFoundHandler } from './middleware/errors.js';
import { rateLimit, requestLogger } from './middleware/security.js';
import { startScheduler, stopScheduler } from './scheduler/index.js';
import { ensureDemoData } from './database/seed-demo.js';
import { backupDatabase } from './database/backup.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        if (config.allowedOrigins.includes(origin)) return callback(null, true);
        // Answer without CORS headers instead of throwing: the browser blocks the
        // read, and the server does not turn a policy decision into a 500.
        return callback(null, false);
      },
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'X-Admin-Key', 'Authorization'],
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(requestLogger);
  app.use('/api', rateLimit(), apiRouter);

  app.get('/', (req, res) => {
    res.json({
      name: 'Kerala Movie Data Comparison Platform',
      version: '1.0.0',
      api: '/api',
      health: '/api/health',
      dataMode: config.dataMode,
    });
  });

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

export async function bootstrap({ listen = true } = {}) {
  ensureDirectories();
  const database = getDb();
  const geography = syncKeralaGeography(database);
  logger.info('geography.synced', geography);

  if (config.autoSeedDemo) {
    try {
      const seed = await ensureDemoData({ database });
      if (seed.seeded) logger.info('demo.seeded', { results: seed.results });
    } catch (error) {
      logger.error('demo.seed.failed', { message: error.message });
    }
  }

  startScheduler({ database });

  if (!listen) return { app: createApp(), database };

  const app = createApp();
  const server = app.listen(config.port, config.host, () => {
    const { port } = server.address();
    logger.info('server.listening', {
      url: `http://${config.host}:${port}`,
      api: `http://${config.host}:${port}/api`,
      dataMode: config.dataMode,
      timezone: config.collection.timezone,
    });
  });

  const shutdown = async (signal) => {
    logger.info('server.shutdown', { signal });
    stopScheduler();
    server.close();
    if (config.database.backupOnStart) {
      try {
        await backupDatabase(database);
      } catch (error) {
        logger.error('database.backup.failed', { message: error.message });
      }
    }
    closeDb();
    process.exit(0);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  return { app, server, database };
}

const isDirectRun = process.argv[1] && process.argv[1].endsWith('server.js');
if (isDirectRun) {
  bootstrap().catch((error) => {
    logger.error('server.bootstrap.failed', { message: error.message, stack: error.stack });
    process.exit(1);
  });
}

export default createApp;
