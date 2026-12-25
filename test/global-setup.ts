import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrated } from "./helpers.ts";

export default async function setup() {
  const folder = mkdtempSync(join(tmpdir(), "job-tracker-test-"));
  const pg = await migrated();
  const image = join(folder, "db.tar");
  writeFileSync(image, Buffer.from(await (await pg.dumpDataDir("none")).arrayBuffer()));
  await pg.close();
  process.env.TEST_DB_IMAGE = image;
  return () => rmSync(folder, { recursive: true });
}
