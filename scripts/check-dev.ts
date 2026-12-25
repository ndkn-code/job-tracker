/**
 * End-to-end check with synthetic data: a fake Plane server on this machine, the built app, and the
 * Neon dev branch. Run `npm run db:migrate` and `npm run build` first. Safe to run again.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { SESSION_COOKIE, createSession, hashPassword } from "../lib/auth.ts";
import { neonDb } from "../lib/db.ts";
import { loadHistory, parseHistory } from "../lib/history.ts";
import { FakePlane } from "../test/fake-plane.ts";
import { HISTORY, ITEMS, manyItems } from "../test/fixtures.ts";
import { checkTarget, databaseUrl, run } from "./target.ts";

const APP = 3107;
const PLANE = 3108;

run(async () => {
  const db = neonDb(databaseUrl());
  await checkTarget(db, { allowProduction: false });
  const [other] = await db.query("select count(*)::int as n from applications where identifier not like 'DEMO-%'");
  if (other.n) throw new Error("Refusing to run: the dev branch holds rows that are not synthetic.");

  const plane = new FakePlane([...ITEMS.map((i) => ({ ...i })), ...manyItems(230)]);
  const server = createServer(async (req, res) => {
    const reply = await plane.fetch(`http://127.0.0.1:${PLANE}${req.url}`, { method: req.method });
    res.writeHead(reply.status, Object.fromEntries(reply.headers));
    res.end(await reply.text());
  }).listen(PLANE, "127.0.0.1");

  const secret = randomBytes(32).toString("hex");
  const auth = { AUTH_PASSWORD_HASH: hashPassword(randomBytes(12).toString("hex")), SESSION_SECRET: randomBytes(32).toString("hex") };
  let log = "";
  const start = (port: number, extra: Record<string, string> = {}) => spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(port)], {
    env: {
      ...process.env, ...auth, SYNC_SECRET: secret, PLANE_API_KEY: "synthetic", PLANE_WORKSPACE_SLUG: "demo",
      PLANE_PROJECT_ID: "p1", PLANE_API_BASE: `http://127.0.0.1:${PLANE}/api/v1`, DEMO_MODE: "", ...extra,
    },
  });
  const app = start(APP);
  app.stdout.on("data", (d) => (log += d));
  app.stderr.on("data", (d) => (log += d));

  const post = async (token = secret) => {
    const res = await fetch(`http://127.0.0.1:${APP}/api/sync`, { method: "POST", headers: { authorization: `Bearer ${token}` } });
    return [res.status, await res.json()];
  };
  const page = (port = APP, cookie = `${SESSION_COOKIE}=${createSession(auth)}`) =>
    fetch(`http://127.0.0.1:${port}/`, { headers: { cookie }, redirect: "manual" });
  const lastRun = async () =>
    (await db.query("select status, items_seen, status_changes, error_code from sync_runs order by id desc limit 1"))[0];
  const setState = (state: string) => (plane.items.find((i) => i.n === 16)!.state = state);
  const step = (name: string) => console.log(`ok  ${name}`);

  try {
    for (let i = 0; !log.includes("Ready"); i++) {
      if (i > 100 || app.exitCode !== null) throw new Error("The app did not start. Run npm run build first.");
      await new Promise((r) => setTimeout(r, 200));
    }
    assert.deepEqual(await post("wrong"), [401, { status: "unauthorized" }]);
    assert.equal(plane.calls.length, 0);
    step("a wrong secret is refused before any work");

    const t = Date.now();
    assert.deepEqual(await post(), [200, { status: "ok" }]);
    assert.equal((await lastRun()).items_seen, 247);
    step(`synced 247 synthetic items over 3 pages in ${Date.now() - t} ms`);

    await post();
    assert.deepEqual(await lastRun(), { status: "ok", items_seen: 247, status_changes: 0, error_code: null });
    step("the same sync again changes nothing");

    // Found and Skipped are both outside every metric, so repeat runs keep the totals below.
    setState("Skipped");
    await post();
    assert.equal((await lastRun()).status_changes, 1);
    setState("Found");
    await post();
    assert.equal((await lastRun()).status_changes, 1);
    step("status changes are recorded");

    const snapshot = () => db.query("select * from applications order by id");
    const before = await snapshot();
    setState("Offer");
    plane.intercept = (url) => (url.searchParams.get("cursor") === "100:2:0" ? new Response("PRIVATE-MARKER", { status: 404 }) : undefined);
    assert.deepEqual(await post(), [502, { status: "failed", code: "plane_http" }]);
    assert.deepEqual(await snapshot(), before);
    step("a failure on page 3 leaves every row as it was");

    const pair = await (async () => {
      plane.intercept = () => undefined;
      setState("Found");
      return Promise.all([post(), post()]);
    })();
    assert.ok(pair.every(([code]) => code === 200 || code === 202) && pair.some(([code]) => code === 200));
    step(`two syncs at once are safe (${pair.map(([code]) => code).join(" and ")})`);

    assert.equal((await loadHistory(db, parseHistory(HISTORY))).unmatchedLines.length, 0);
    assert.equal((await loadHistory(db, parseHistory(HISTORY))).added, 0);
    const [totals] = await db.query(`select jobs::int, applied::int, replied::int, positive_replies::int,
      interviewing::int, offers::int, applied_date_unknown::int from metric_totals`);
    // 16 jobs from ITEMS plus 230 from manyItems, by hand: 11+165, 5+66, 4+33.
    assert.deepEqual(totals, {
      jobs: 246, applied: 176, replied: 71, positive_replies: 37, interviewing: 1, offers: 1, applied_date_unknown: 1,
    });
    step("metric totals match the hand count");

    const warm = await fetch(`http://127.0.0.1:${APP}/api/sync/warm`, { method: "POST", headers: { authorization: `Bearer ${secret}` } });
    assert.equal(warm.status, 204);
    await new Promise((r) => setTimeout(r, 1500)); // the warm-up stores the new rows just after it answers
    const lastOk = await db.query("select to_char(finished_at at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS') as at from last_successful_sync");
    const html = await (await page()).text();
    assert.ok(html.includes("Alder Test Co") && html.includes(String(lastOk[0].at)));
    step("after the warm-up the first page load already shows the last sync");
    for (const cookie of ["", `${SESSION_COOKIE}=v1.9999999999.AAAAAAAAAAAAAAAA.${"A".repeat(43)}`]) {
      const res = await page(APP, cookie);
      assert.equal(res.status, 307);
      assert.doesNotMatch(await res.text(), /Test Co|DEMO-/);
    }
    step("without a valid session the page redirects and holds no data");

    const offline = start(APP + 2, { DATABASE_URL: "postgresql://nobody:none@127.0.0.1:1/none" });
    try {
      let res: Response | undefined;
      for (let i = 0; i < 60 && !res; i++) res = await page(APP + 2).catch(() => new Promise<undefined>((r) => setTimeout(() => r(undefined), 250)));
      assert.ok((await res!.text()).includes("Alder Test Co"));
      step("the page loads from the cache with the database unreachable");
    } finally {
      offline.kill();
    }

    assert.doesNotMatch(log + JSON.stringify(await snapshot()) + html, /PRIVATE-MARKER|sponsor|visa|@example/i);
    step("no private text in the rows or the server log");
  } finally {
    app.kill();
    server.close();
  }
});
