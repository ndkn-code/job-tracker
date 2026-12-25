import { unstable_cache } from "next/cache";
import { type Snapshot, readBoard } from "./board.ts";
import { dbFromEnv } from "./db.ts";

export const CACHE_TAG = "dashboard";
export const isDemo = () => process.env.DEMO_MODE === "1";

const read = async () => {
  try {
    return await readBoard(dbFromEnv());
  } catch {
    // Next.js logs what is thrown here, and driver errors can name the host or quote a query.
    throw new Error("database");
  }
};
// Next.js builds the cache key from the function's source text, which can differ between the page and the
// warm-up route once minified. A fixed text makes them share one entry. Raise the version below when the
// shape of Snapshot changes, because entries outlive a deployment.
read.toString = () => "dashboard-snapshot";
const cached = unstable_cache(read, ["v1"], { tags: [CACHE_TAG], revalidate: false });

/** The rows of the last sync. After the first load this never waits on the database. */
export async function getSnapshot(): Promise<Snapshot> {
  if (isDemo()) return (await import("./demo/index.ts")).demoSnapshot();
  return cached();
}
