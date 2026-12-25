import { isAuthorized } from "../../../../lib/sync-handler.ts";
import { getSnapshot } from "../../../../lib/snapshot.ts";

/** Called right after a sync, while the database is awake, so the next visit already has the new rows. */
export async function POST(request: Request) {
  if (!isAuthorized(request.headers.get("authorization"), process.env.SYNC_SECRET)) {
    return new Response(null, { status: 401 });
  }
  try {
    await getSnapshot();
    return new Response(null, { status: 204 });
  } catch {
    console.error("warm-up failed");
    return new Response(null, { status: 502 });
  }
}
