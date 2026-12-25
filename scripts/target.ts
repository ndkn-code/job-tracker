import type { Db } from "../lib/db.ts";

/**
 * Scripts write to the dev branch unless --production is passed. The branch id is read from the
 * server itself, so a wrong connection string is caught, not just a wrong label.
 */
export async function checkTarget(db: Pick<Db, "query">, { allowProduction }: { allowProduction: boolean }) {
  if (allowProduction && process.argv.includes("--production")) return;
  const { NEON_BRANCH, NEON_BRANCH_ID } = process.env;
  const [row] = await db.query("select current_setting('neon.branch_id', true) as id");
  if (!/^dev/i.test(NEON_BRANCH ?? "") || !NEON_BRANCH_ID || row?.id !== NEON_BRANCH_ID) {
    throw new Error("Refusing to run: this connection is not the Neon dev branch.");
  }
}

export function databaseUrl(): string {
  const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL_UNPOOLED is not set");
  return url;
}

export function run(main: () => Promise<void>) {
  main().catch((error: unknown) => {
    // Connection errors can include the host, so print them only for our own messages.
    const code = (error as { code?: string }).code;
    console.error(code && code !== "ERR_ASSERTION" ? `Database error ${code}` : (error as Error).message);
    process.exitCode = 1;
  });
}
