import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

const databaseUrl = process.env.DATABASE_URL;

const globalForDb = globalThis as typeof globalThis & {
  __arenaNextJsPostgresqlPool?: Pool;
};

const rawPool = databaseUrl
  ? (globalForDb.__arenaNextJsPostgresqlPool ??
    new Pool({
      connectionString: databaseUrl,
    }))
  : null;

if (rawPool && process.env.NODE_ENV !== "production") {
  globalForDb.__arenaNextJsPostgresqlPool = rawPool;
}

export const pool = rawPool as unknown as Pool;
export const db = (rawPool ? drizzle(rawPool) : undefined) as unknown as ReturnType<
  typeof drizzle
>;
