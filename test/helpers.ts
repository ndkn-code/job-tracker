import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import type { Db, Row } from "../lib/db.ts";
import { readPlane } from "../lib/plane.ts";
import { runSync } from "../lib/sync.ts";
import type { FakePlane } from "./fake-plane.ts";

export const config = { apiKey: "test-key", workspace: "demo", project: "p1", baseUrl: "https://plane.test/api/v1" };

/** The real migrations with a fixed "today" of 2026-03-31. */
export async function migrated(): Promise<PGlite> {
  const pg = await PGlite.create();
  const folder = new URL("../migrations/", import.meta.url);
  for (const f of readdirSync(folder).sort()) await pg.exec(readFileSync(new URL(f, folder), "utf8"));
  await pg.exec("create or replace function app_today() returns date language sql stable as $$ select date '2026-03-31' $$");
  return pg;
}

/** An isolated in-process Postgres. test/global-setup.ts builds one image that every test loads. */
export async function testDb(): Promise<Db & { close(): Promise<void> }> {
  const image = process.env.TEST_DB_IMAGE;
  const pg = image ? await PGlite.create({ loadDataDir: new Blob([readFileSync(image)]) }) : await migrated();
  return {
    query: async (text, params) => (await pg.query<Row>(text, params)).rows,
    transaction: (statements) =>
      pg.transaction(async (tx) => {
        const out: Row[][] = [];
        for (const s of statements) out.push((await tx.query<Row>(s.text, s.params)).rows);
        return out;
      }),
    close: () => pg.close(),
  };
}

export const sync = (db: Db, plane: FakePlane) =>
  runSync(db, () => readPlane(config, { fetch: plane.fetch, sleep: async () => undefined }));
