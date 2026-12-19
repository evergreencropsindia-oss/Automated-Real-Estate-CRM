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

export const pool: Pool =
  rawPool ??
  (new Proxy(
    {},
    {
      get() {
        throw new Error("DATABASE_URL is required");
      },
    },
  ) as Pool);

export const db = rawPool
  ? drizzle(rawPool)
  : (new Proxy(
      {},
      {
        get() {
          throw new Error("DATABASE_URL is required");
        },
      },
    ) as ReturnType<typeof drizzle>);
