import { neon } from "@neondatabase/serverless";

export type Row = Record<string, unknown>;
export type Statement = { text: string; params?: unknown[] };

/** The small surface the app needs, so tests can use an in-process Postgres. */
export interface Db {
  query(text: string, params?: unknown[]): Promise<Row[]>;
  /** Runs every statement in one transaction. Any error rolls all of them back. */
  transaction(statements: Statement[]): Promise<Row[][]>;
}

export function neonDb(url: string): Db {
  const sql = neon(url);
  return {
    query: async (text, params = []) => (await sql.query(text, params)) as Row[],
    transaction: async (statements) =>
      (await sql.transaction(statements.map((s) => sql.query(s.text, s.params ?? [])))) as Row[][],
  };
}

export function dbFromEnv(env: Record<string, string | undefined> = process.env): Db {
  if (env.DEMO_MODE === "1") throw new Error("DEMO_MODE never connects to the database");
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  return neonDb(env.DATABASE_URL);
}
