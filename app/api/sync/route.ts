import { revalidateTag } from "next/cache";
import { dbFromEnv } from "../../../lib/db.ts";
import { planeConfigFromEnv, readPlane } from "../../../lib/plane.ts";
import { CACHE_TAG } from "../../../lib/snapshot.ts";
import { runSync } from "../../../lib/sync.ts";
import { handleSync } from "../../../lib/sync-handler.ts";

export const maxDuration = 120;

export function POST(request: Request) {
  return handleSync(request, {
    secret: process.env.SYNC_SECRET,
    sync: async () => runSync(dbFromEnv(), async () => readPlane(planeConfigFromEnv())),
    // The old rows are served until /api/sync/warm or the next visit has loaded the new ones.
    revalidate: () => revalidateTag(CACHE_TAG, "max"),
  });
}
