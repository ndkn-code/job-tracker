import { revalidateTag } from "next/cache";
import { dbFromEnv } from "../../../lib/db.ts";
import { planeConfigFromEnv, readPlane } from "../../../lib/plane.ts";
import { runSync } from "../../../lib/sync.ts";
import { handleSync } from "../../../lib/sync-handler.ts";

export const maxDuration = 120;

export function POST(request: Request) {
  return handleSync(request, {
    secret: process.env.SYNC_SECRET,
    sync: async () => runSync(dbFromEnv(), async () => readPlane(planeConfigFromEnv())),
    // The future dashboard must cache its rows under this tag.
    revalidate: () => revalidateTag("dashboard", "max"),
  });
}
