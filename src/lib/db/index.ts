import 'server-only';
import { neonConfig, Pool } from '@neondatabase/serverless';
import { drizzle, type NeonDatabase } from 'drizzle-orm/neon-serverless';
import ws from 'ws';
import { getServerEnv } from '@/lib/env.server';
import * as schema from './schema';

let cachedPool: Pool | null = null;
let cachedDb: NeonDatabase<typeof schema> | null = null;

export function getPool(): Pool {
  if (!cachedPool) {
    neonConfig.webSocketConstructor = ws;
    const { DATABASE_URL } = getServerEnv();
    cachedPool = new Pool({ connectionString: DATABASE_URL });
  }
  return cachedPool;
}

export function getDb(): NeonDatabase<typeof schema> {
  if (!cachedDb) {
    cachedDb = drizzle(getPool(), { schema });
  }
  return cachedDb;
}

export { schema };
