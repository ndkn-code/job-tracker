import { createHash, timingSafeEqual } from "node:crypto";
import type { SyncResult } from "./sync.ts";

const MIN_SECRET_LENGTH = 32;
const digest = (s: string) => createHash("sha256").update(s).digest();

/** Constant-time check. Hashing first makes both sides the same length. */
export function isAuthorized(header: string | null, secret: string | undefined): boolean {
  if (!secret || secret.length < MIN_SECRET_LENGTH) return false;
  const token = /^Bearer (.+)$/i.exec(header ?? "")?.[1] ?? "";
  return timingSafeEqual(digest(token), digest(secret));
}

export async function handleSync(
  request: Request,
  deps: { secret: string | undefined; sync: () => Promise<SyncResult>; revalidate: () => void },
): Promise<Response> {
  const reply = (status: number, body: object) =>
    Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

  if (!isAuthorized(request.headers.get("authorization"), deps.secret)) {
    return reply(401, { status: "unauthorized" });
  }
  let result: SyncResult;
  try {
    result = await deps.sync();
  } catch {
    result = { status: "failed", code: "config" };
  }
  if (result.status === "busy") return reply(202, { status: "busy" });
  deps.revalidate(); // after a failure too, so the sync status page can show it
  if (result.status === "ok") return reply(200, { status: "ok" });
  console.error(`sync failed: ${result.code}`);
  return reply(502, result);
}
