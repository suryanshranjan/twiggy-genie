import { mkdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { seed } from "./seed-data";

export interface Queryable {
  query<Row>(sql: string, params?: unknown[]): Promise<Row[]>;
}
export interface Db extends Queryable {
  /** Runs `work` in one transaction: it commits on return and rolls back on throw. */
  transaction<T>(work: (tx: Queryable) => Promise<T>): Promise<T>;
}

/** Hosted Postgres (Neon), used in production. */
function connectPostgres(url: string): Db {
  const pool = new pg.Pool({ connectionString: url, max: 5, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 8_000, query_timeout: 15_000 });
  pool.on("error", (error) => console.error("Idle database connection lost:", error.message)); // unhandled, this would stop the server
  return {
    query: async <Row>(sql: string, params?: unknown[]) => (await pool.query(sql, params)).rows as Row[],
    async transaction(work) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await work({
          query: async <Row>(sql: string, params?: unknown[]) => (await client.query(sql, params)).rows as Row[],
        });
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
  };
}

/** Real Postgres compiled to WASM, so tests, evals and local dev need no database server. */
async function openEmbedded(dataDir?: string): Promise<Db> {
  if (dataDir) mkdirSync(dataDir, { recursive: true });
  const lite = await PGlite.create(dataDir);
  const db: Db = {
    query: async <Row>(sql: string, params?: unknown[]) => (await lite.query<Row>(sql, params)).rows,
    transaction: (work) =>
      lite.transaction((tx) =>
        work({ query: async <Row>(sql: string, params?: unknown[]) => (await tx.query<Row>(sql, params)).rows }),
      ),
  };
  await seed(db, (sql) => lite.exec(sql));
  return db;
}

// Kept on globalThis so hot reload in development reuses the same connection.
const store = globalThis as unknown as { twiggyDb?: Promise<Db> };

export function getDb(): Promise<Db> {
  store.twiggyDb ??= process.env.DATABASE_URL
    ? Promise.resolve(connectPostgres(process.env.DATABASE_URL))
    : openEmbedded(process.env.TWIGGY_DB === "memory" ? undefined : ".pglite");
  return store.twiggyDb;
}
