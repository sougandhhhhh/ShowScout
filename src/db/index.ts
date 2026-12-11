import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import * as schema from './schema';

let cachedDb: ReturnType<typeof drizzle<typeof schema>> | null = null;

/** Returns a cached Drizzle LibSQL/Turso client configured from environment variables. */
export function getDb() {
  if (cachedDb) return cachedDb;

  const url = process.env.TURSO_DATABASE_URL ?? process.env.DATABASE_URL ?? 'file:./local.db';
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
