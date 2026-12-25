"use server";

import { revalidateTag, updateTag } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, SESSION_SECONDS, createSession, keyed, loginConfigured, verifyPassword } from "../lib/auth.ts";
import { dbFromEnv } from "../lib/db.ts";
import { type Limiter, dbLimiter, memoryLimiter, withFallback } from "../lib/login-limit.ts";
import { planeConfigFromEnv, readPlane } from "../lib/plane.ts";
import { AUTO_SYNC_MINUTES } from "../lib/metrics.ts";
import { requireSession } from "../lib/session.ts";
import { CACHE_TAG, isDemo } from "../lib/snapshot.ts";
import { type SyncResult, runSync, syncedWithin } from "../lib/sync.ts";

const memory = memoryLimiter();
const limiter = (): Limiter => (isDemo() ? memory : withFallback(dbLimiter(dbFromEnv()), memory));

export type LoginState = { error: string } | null;

export async function login(_previous: LoginState, form: FormData): Promise<LoginState> {
  if (!loginConfigured()) return { error: "Login is not set up yet. See the README." };
  const h = await headers();
  const address = h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
  const key = keyed(`login:${address}`);
  const limit = limiter();
  if (!(await limit.take(key))) return { error: "Too many attempts. Try again in 15 minutes." };
  if (!verifyPassword(String(form.get("password") ?? ""))) return { error: "That password is not right." };
  await limit.clear(key);
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(h.get("host") ?? "");
  (await cookies()).set(SESSION_COOKIE, createSession(), {
    httpOnly: true, secure: !local, sameSite: "lax", path: "/", maxAge: SESSION_SECONDS,
  });
  redirect("/");
}

export async function logout(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}

export type RefreshResult = SyncResult | { status: "demo" } | { status: "recent" };

/**
 * The same sync as /api/sync, for the signed-in user. The sync secret is not involved.
 * With `onlyIfOld` it does nothing when a good sync is recent, because the page that asks may hold older rows.
 */
export async function refreshNow(onlyIfOld = false): Promise<RefreshResult> {
  await requireSession();
  if (isDemo()) return { status: "demo" };
  const db = dbFromEnv();
  // If this check fails, the sync below fails too and reports why.
  if (onlyIfOld === true && (await syncedWithin(db, AUTO_SYNC_MINUTES).catch(() => false))) return { status: "recent" };
  const result = await runSync(db, async () => readPlane(planeConfigFromEnv()));
  if (result.status === "ok") updateTag(CACHE_TAG);
  else if (result.status === "failed") revalidateTag(CACHE_TAG, "max");
  return result;
}
