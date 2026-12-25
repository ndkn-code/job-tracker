import { expect, test, vi } from "vitest";
import { dbFromEnv } from "../lib/db.ts";
import { handleSync } from "../lib/sync-handler.ts";
import type { SyncResult } from "../lib/sync.ts";

const secret = "s".repeat(40);
async function call(auth: string | null, result: SyncResult | Error, configured: string | undefined = secret) {
  const sync = vi.fn(async () => {
    if (result instanceof Error) throw result;
    return result;
  });
  const revalidate = vi.fn();
  const request = new Request("http://test/api/sync", { method: "POST", headers: auth ? { authorization: auth } : {} });
  const res = await handleSync(request, { secret: configured, sync, revalidate });
  return { code: res.status, body: await res.json(), ran: sync.mock.calls.length, revalidated: revalidate.mock.calls.length };
}
const ok: SyncResult = { status: "ok", seen: 1, changes: 0 };

test.each([null, "Bearer wrong", `Basic ${secret}`, "Bearer ", secret])("refuses %s before doing anything", async (auth) => {
  expect(await call(auth, ok)).toEqual({ code: 401, body: { status: "unauthorized" }, ran: 0, revalidated: 0 });
});

test("a missing or short secret refuses everyone", async () => {
  expect((await call("Bearer ", ok, "")).code).toBe(401);
  expect((await call("Bearer short", ok, "short")).code).toBe(401);
});

test("revalidates after a finished sync, and never quotes an error", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const auth = `Bearer ${secret}`;
  expect(await call(auth, ok)).toEqual({ code: 200, body: { status: "ok" }, ran: 1, revalidated: 1 });
  expect(await call(auth, { status: "busy" })).toMatchObject({ code: 202, revalidated: 0 });
  expect(await call(auth, { status: "failed", code: "plane_auth" })).toMatchObject({ code: 502, revalidated: 1 });
  const thrown = await call(auth, new Error("postgres://secret-host"));
  expect(thrown).toMatchObject({ code: 502, revalidated: 1 });
  expect(JSON.stringify(thrown.body)).not.toContain("secret-host");
});

test("demo mode never gets a database connection", () => {
  expect(() => dbFromEnv({ DEMO_MODE: "1", DATABASE_URL: "postgres://u:p@h.test/d" })).toThrow("DEMO_MODE");
});
