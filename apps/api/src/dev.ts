import { serve } from '@hono/node-server';
import app from './index';
import { defaultBmsMonitorService } from '../../../src/providers/bookmyshow-monitor/index';

defaultBmsMonitorService.startScheduler({ runImmediately: false });
serve({ fetch: app.fetch, port: Number(process.env.PORT ?? 8787) });
