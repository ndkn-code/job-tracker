import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { Client } from "@neondatabase/serverless";
import { checkTarget, databaseUrl, run } from "./target.ts";

run(async () => {
  const client = new Client(databaseUrl());
  await client.connect();
  try {
    await checkTarget({ query: async (t) => (await client.query(t)).rows }, { allowProduction: true });
    await client.query("select pg_advisory_lock(72025)");
    await client.query(`create table if not exists schema_migrations (
      name text primary key, checksum text not null, applied_at timestamptz not null default now())`);
    const done = new Map<string, string>(
      (await client.query("select name, checksum from schema_migrations")).rows.map((r) => [r.name, r.checksum]),
    );
    const folder = new URL("../migrations/", import.meta.url);
    for (const name of readdirSync(folder).filter((f) => f.endsWith(".sql")).sort()) {
      const sql = readFileSync(new URL(name, folder), "utf8");
      const checksum = createHash("sha256").update(sql).digest("hex");
      if (done.has(name)) {
        if (done.get(name) !== checksum) throw new Error(`${name} changed after it was applied. Add a new file.`);
        console.log(`${name}: already applied`);
        continue;
      }
      await client.query("begin");
      try {
        await client.query(sql);
        await client.query("insert into schema_migrations (name, checksum) values ($1, $2)", [name, checksum]);
        await client.query("commit");
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
      console.log(`${name}: applied`);
    }
  } finally {
    await client.end();
  }
});
