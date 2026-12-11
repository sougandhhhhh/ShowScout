import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import * as schema from './schema';

export function getDb(d1?: D1Database) {
  const cfEnv = env as unknown as { DB?: D1Database };
  const binding = d1 ?? cfEnv.DB;
  if (!binding) {
    throw new Error('Cloudflare D1 binding "DB" is not available.');
  }
  return drizzle(binding, { schema });
}

export type ShowScoutDb = ReturnType<typeof getDb>;
export { schema };
