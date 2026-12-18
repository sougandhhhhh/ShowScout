import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import * as schema from './schema.ts';

let cachedDb: ReturnType<typeof drizzle<typeof schema>> | null = null;

function resolveLocalDbUrl(): string {
  const bundledPath = path.resolve(process.cwd(), 'data/showscout.db');
  if (process.env.VERCEL) {
    const tmpPath = '/tmp/showscout.db';
    if (!fs.existsSync(tmpPath) && fs.existsSync(bundledPath)) {
      fs.copyFileSync(bundledPath, tmpPath);
    }
    return `file:${tmpPath}`;
  }
  return `file:${bundledPath}`;
}

/** Returns a cached Drizzle LibSQL/Turso client configured from environment variables or the bundled SQLite DB. */
export function getDb() {
  if (cachedDb) return cachedDb;

  const url = process.env.TURSO_DATABASE_URL ?? process.env.DATABASE_URL ?? resolveLocalDbUrl();
  const authToken = process.env.TURSO_AUTH_TOKEN ?? process.env.DATABASE_AUTH_TOKEN;

  const client = createClient({
    url,
    ...(authToken ? { authToken } : {}),
  });

  cachedDb = drizzle(client, { schema });
  return cachedDb;
}

export type ShowScoutDb = ReturnType<typeof getDb>;
export { schema };
