import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { runSync, syncedWithin } from "../lib/sync.ts";
import { FakePlane, uuid } from "./fake-plane.ts";
import { ITEMS, manyItems } from "./fixtures.ts";
import { sync, testDb } from "./helpers.ts";

let db: Awaited<ReturnType<typeof testDb>>;
beforeEach(async () => void (db = await testDb()));
afterEach(() => db.close());

const jobs = () => db.query("select *, applied_on::text as applied_on from applications order by id");
const changes = () =>
  db.query("select from_status, to_status, changed_on::text as changed_on, source from status_changes order by id");
const copy = () => new FakePlane(ITEMS.map((i) => ({ ...i })));

test("stores every page, and leaves Reference items out", async () => {
  expect(await sync(db, new FakePlane([...ITEMS, ...manyItems(230)]))).toEqual({ status: "ok", seen: 247, changes: 0 });
  expect(await jobs()).toHaveLength(246);
  const [run] = await db.query("select status, items_seen, items_reference, error_code from sync_runs");
  expect(run).toEqual({ status: "ok", items_seen: 247, items_reference: 1, error_code: null });
});

test("running twice changes nothing", async () => {
  const plane = copy();
  await sync(db, plane);
  const before = await jobs();
  expect(await sync(db, plane)).toMatchObject({ status: "ok", changes: 0 });
  expect(await jobs()).toEqual(before); // updated_at included
  expect(await changes()).toEqual([]);
});

test("records each status change once", async () => {
  const plane = copy();
  await sync(db, plane);
  plane.items[0].state = "Interviewing";
  expect(await sync(db, plane)).toMatchObject({ changes: 1 });
  await sync(db, plane);
  plane.items[0].state = "Rejected";
  await sync(db, plane);
  expect(await changes()).toEqual([
    { from_status: "Submitted", to_status: "Interviewing", changed_on: "2026-03-31", source: "sync" },
    { from_status: "Interviewing", to_status: "Rejected", changed_on: "2026-03-31", source: "sync" },
  ]);
  const [fact] = await db.query("select status, positive_reply from application_facts where identifier = 'DEMO-1'");
  expect(fact).toEqual({ status: "Rejected", positive_reply: true });
});

test("the first reply date is unknown when the reply came before recording began", async () => {
  const plane = copy();
  plane.items[0].state = "Interviewing";
  await sync(db, plane);
  plane.items[0].state = "Rejected";
  plane.items[1].state = "Submitted";
  await sync(db, plane);
  plane.items[1].state = "Assessment";
  await sync(db, plane);
  const rows = await db.query(
    "select identifier, first_reply_on::text as d from application_board where identifier in ('DEMO-1', 'DEMO-2') order by 1",
  );
  expect(rows).toEqual([{ identifier: "DEMO-1", d: null }, { identifier: "DEMO-2", d: "2026-03-31" }]);
});

test("an item deleted between pages stops the run", async () => {
  const plane = new FakePlane([...ITEMS, ...manyItems(230)]);
  await sync(db, plane);
  plane.intercept = (url) => {
    if (url.pathname.endsWith("/work-items/") && url.searchParams.get("cursor") === "100:1:0") plane.items = plane.items.slice(1);
    return undefined;
  };
  expect(await sync(db, plane)).toEqual({ status: "failed", code: "plane_incomplete" });
  expect(await db.query("select count(*)::int as n from applications where not in_plane")).toEqual([{ n: 0 }]);
});

test("a failure part way through the pages changes no rows", async () => {
  const plane = new FakePlane([...ITEMS, ...manyItems(230)]);
  await sync(db, plane);
  const before = await jobs();
  plane.items = plane.items.map((i) => ({ ...i, state: "Rejected", start: null }));
  plane.intercept = (url) =>
    url.searchParams.get("cursor") === "100:2:0" ? new Response("", { status: 500 }) : undefined;
  expect(await sync(db, plane)).toEqual({ status: "failed", code: "plane_http" });
  expect(await jobs()).toEqual(before);
  expect(await changes()).toEqual([]);
  expect(await db.query("select status, error_code from sync_runs order by id desc limit 1")).toEqual([
    { status: "failed", error_code: "plane_http" },
  ]);
});

test("an empty answer never wipes existing rows", async () => {
  await sync(db, copy());
  expect(await sync(db, new FakePlane([]))).toEqual({ status: "failed", code: "plane_empty" });
  expect(await db.query("select count(*)::int as n from applications where in_plane")).toEqual([{ n: 16 }]);
});

test("a database error part way through the write rolls everything back", async () => {
  const plane = copy();
  await sync(db, plane);
  const before = await jobs();
  plane.items[0].state = "Offer";
  await db.query("alter table applications add constraint boom check (status <> 'Offer') not valid");
  expect(await sync(db, plane)).toEqual({ status: "failed", code: "database" });
  expect(await jobs()).toEqual(before);
  expect(await changes()).toEqual([]); // the change row was written first, then rolled back
});

test("an unknown state is stored and counted as Other", async () => {
  await sync(db, copy());
  expect(await db.query("select status from applications where identifier = 'DEMO-14'")).toEqual([{ status: "Other" }]);
  expect(await db.query("select jobs::int from metric_by_status where status = 'Other'")).toEqual([{ jobs: 1 }]);
});

test("items gone from Plane are kept and flagged, and return cleanly", async () => {
  const plane = copy();
  await sync(db, plane);
  const [gone] = plane.items.splice(0, 1);
  await sync(db, plane);
  const flag = () => db.query("select in_plane from applications where identifier = 'DEMO-1'");
  expect(await flag()).toEqual([{ in_plane: false }]);
  expect((await db.query("select applied::int from metric_totals"))[0].applied).toBe(10);
  plane.items.push(gone);
  await sync(db, plane);
  expect(await flag()).toEqual([{ in_plane: true }]);
});

test("a job later marked Reference stops counting but keeps its row", async () => {
  const plane = copy();
  await sync(db, plane);
  plane.items[0].labels = ["reference (not a job)"];
  await sync(db, plane);
  expect(await jobs()).toHaveLength(16);
  expect(await db.query("select 1 from application_facts where id = $1", [uuid(1, 1)])).toEqual([]);
});

test("a second sync while one is running does nothing, and an abandoned run is released", async () => {
  await db.query("insert into sync_runs default values");
  const read = vi.fn();
  expect(await runSync(db, read)).toEqual({ status: "busy" });
  expect(read).not.toHaveBeenCalled();
  await db.query("update sync_runs set started_at = now() - interval '11 minutes'");
  expect(await sync(db, copy())).toMatchObject({ status: "ok" });
});

test("no private text reaches the database or the console", async () => {
  const spies = (["log", "info", "warn", "error"] as const).map((m) => vi.spyOn(console, m));
  await sync(db, copy());
  const tables = await db.query("select table_name as t from information_schema.tables where table_schema = 'public'");
  const dump = JSON.stringify(await Promise.all(tables.map(({ t }) => db.query(`select * from "${t}"`))));
  expect(dump).toContain("Alder Test Co");
  expect(dump).not.toMatch(/PRIVATE-MARKER|sponsor|visa|@example|posting|https?:/i);
  for (const spy of spies) expect(spy).not.toHaveBeenCalled();
});

test("status history is append only", async () => {
  const plane = copy();
  await sync(db, plane);
  plane.items[0].state = "Rejected";
  await sync(db, plane);
  await expect(db.query("delete from status_changes")).rejects.toThrow("append only");
  await expect(db.query("update status_changes set to_status = 'Offer'")).rejects.toThrow("append only");
});

test("knows whether a good sync is recent", async () => {
  expect(await syncedWithin(db, 60)).toBe(false);
  await sync(db, copy());
  expect(await syncedWithin(db, 60)).toBe(true);
  await db.query("update sync_runs set finished_at = now() - interval '61 minutes'");
  await db.query("insert into sync_runs (status, finished_at) values ('failed', now())"); // a failure does not count
  expect(await syncedWithin(db, 60)).toBe(false);
});
