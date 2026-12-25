import { readFileSync } from "node:fs";
import { neonDb } from "../lib/db.ts";
import { loadHistory, parseHistory } from "../lib/history.ts";
import { checkTarget, databaseUrl, run } from "./target.ts";

run(async () => {
  const file = process.argv.slice(2).find((a) => !a.startsWith("--"));
  if (!file) throw new Error("Usage: npm run db:history -- <file.csv>");
  const db = neonDb(databaseUrl());
  await checkTarget(db, { allowProduction: true });
  const result = await loadHistory(db, parseHistory(readFileSync(file, "utf8")));
  console.log(`Added ${result.added}, already loaded ${result.alreadyLoaded}.`);
  if (result.unmatchedLines.length) {
    console.log(`No application for CSV lines: ${result.unmatchedLines.join(", ")}. Run a sync first.`);
  }
});
