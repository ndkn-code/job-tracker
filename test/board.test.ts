import { afterAll, beforeAll, expect, test } from "vitest";
import { type Job, type Snapshot, readBoard } from "../lib/board.ts";
import { todayAt, weekStart } from "../lib/dates.ts";
import { demoSnapshot } from "../lib/demo/index.ts";
import { loadHistory, parseHistory } from "../lib/history.ts";
import * as m from "../lib/metrics.ts";
import { FakePlane } from "./fake-plane.ts";
import { HISTORY, ITEMS, manyItems } from "./fixtures.ts";
import { sync, testDb } from "./helpers.ts";

const TODAY = "2026-03-31";
let db: Awaited<ReturnType<typeof testDb>>;
let board: Snapshot;
const job = (id: string) => board.jobs.find((j) => j.identifier === id)!;
beforeAll(async () => {
  db = await testDb();
  await sync(db, new FakePlane([...ITEMS, ...manyItems(230)]));
  await loadHistory(db, parseHistory(HISTORY));
  board = await readBoard(db);
});
afterAll(() => db.close());

test("the page adds up to the same numbers as the SQL views", async () => {
  const jobs = board.jobs;
  const t = m.totals(jobs, TODAY);
  expect((await db.query(`select applied::int, replied::int, positive_replies::int as positive, offers::int,
    interviewing::int, applied_date_unknown::int as "dateUnknown" from metric_totals`))[0]).toEqual({
    applied: t.applied, replied: t.replied, positive: t.positive, offers: t.offers,
    interviewing: t.interviewing, dateUnknown: t.dateUnknown,
  });

  expect(m.funnel(jobs)).toEqual(
    await db.query("select stage, jobs::int, pct_of_applied::float as pct from metric_funnel order by position"),
  );

  const columns = "applied::int, replied::int, positive_replies::int as positive, reply_rate::float as rate";
  const sorted = (rows: unknown[]) => (rows as { name: string }[]).sort((a, b) => (a.name < b.name ? -1 : 1));
  for (const [by, view, name] of [
    ["track", "metric_by_track", "track"],
    ["site", "metric_by_site", "site"],
    ["outreach", "metric_by_outreach", "case when has_outreach then 'Outreach sent' else 'No outreach' end"],
  ] as const) {
    expect(sorted(m.groupBy(jobs, by))).toEqual(sorted(await db.query(`select ${name} as name, ${columns} from ${view}`)));
  }

  const days = [...m.byDay(jobs).values()].filter((d) => d.applied).map((d) => ({ day: d.day, applied: d.applied }));
  expect(days.sort((a, b) => (a.day < b.day ? -1 : 1))).toEqual(
    await db.query("select day::text, applied::int from metric_applied_by_day order by metric_applied_by_day.day"),
  );
  expect(m.byWeek(jobs, TODAY, 12).filter((w) => w.applied).map((w) => ({ start: w.start, applied: w.applied }))).toEqual(
    await db.query("select week_start::text as start, applied::int from metric_applied_by_week order by week_start"),
  );
});

test("tabs and follow-ups agree with SQL, and tabs cover every applied job once", async () => {
  const tabs: Record<string, number> = {};
  for (const j of board.jobs) {
    const tab = m.tabOf(j, TODAY);
    expect(tab !== null).toBe(j.applied);
    if (tab) tabs[tab] = (tabs[tab] ?? 0) + 1;
  }
  const rows = await db.query("select tab, jobs::int from metric_by_tab");
  expect(tabs).toEqual(Object.fromEntries(rows.map((r) => [r.tab, r.jobs])));
  const due = board.jobs.filter((j) => m.isDue(j, TODAY)).map((j) => j.identifier).sort();
  expect(due).toEqual((await db.query("select identifier from follow_up_list")).map((r) => r.identifier as string).sort());
  expect(due.length).toBe(m.totals(board.jobs, TODAY).due);
});

test("tab, days waiting and days to reply for known jobs", () => {
  const see = (id: string) => [m.tabOf(job(id), TODAY), m.daysWaiting(job(id), TODAY), m.daysToReply(job(id))];
  expect(see("DEMO-1")).toEqual(["follow_up", 29, null]);
  expect(see("DEMO-2")).toEqual(["follow_up", 14, null]);
  expect(see("DEMO-3")).toEqual(["waiting", 13, null]);
  expect(see("DEMO-8")).toEqual(["waiting", null, null]); // date unknown
  expect(see("DEMO-7")).toEqual(["closed", null, 5]); // interviewed after 5 days, then rejected
  expect(see("DEMO-9")).toEqual(["replied", null, null]); // reply date not recorded
  expect(see("DEMO-16")).toEqual([null, null, null]);
  expect(job("DEMO-7").history.map((h) => h.to)).toEqual(["Submitted", "Interviewing", "Rejected"]);
});

test("outcomes add up to the applied jobs of a track", () => {
  const track = board.jobs.filter((j) => j.tracks.includes("Data Analyst"));
  expect(m.outcomes(track).reduce((n, o) => n + o.jobs, 0)).toBe(track.filter((j) => j.applied).length);
});

test("filters", () => {
  const only = (f: Partial<m.Filters>) => m.applyFilters(board.jobs, { ...m.NO_FILTERS, ...f });
  expect(only({})).toHaveLength(board.jobs.length);
  expect(only({ backfilled: false }).some((j) => j.identifier === "DEMO-8")).toBe(false);
  expect(only({ tracks: ["Business Analyst"] }).every((j) => j.tracks.includes("Business Analyst"))).toBe(true);
  const range = only({ from: "2026-03-09", to: "2026-03-10" });
  expect(range.length).toBeGreaterThan(0);
  expect(range.every((j) => j.applied_on === "2026-03-09" || j.applied_on === "2026-03-10")).toBe(true);
});

test("CSV quotes cells and disarms formulas", () => {
  const evil: Job = { ...job("DEMO-1"), company: '=HYPERLINK("x")', role: 'A "B", C' };
  const [, row] = m.toCsv([evil], TODAY).split("\r\n");
  expect(row).toContain(`"'=HYPERLINK(""x"")","A ""B"", C"`);
});

test("sync goes stale after 3 hours", () => {
  const now = Date.parse("2026-03-31T12:00:00Z");
  expect(m.isStale("2026-03-31T09:00:00Z", now)).toBe(false);
  expect(m.isStale("2026-03-31T08:59:00Z", now)).toBe(true);
  expect(m.isStale(null, now)).toBe(true);
});

test("the board has no private text and no internal ids", () => {
  expect(JSON.stringify(board)).not.toMatch(/PRIVATE|sponsor|visa|@example|https?:|00000001-0000/i);
});

test("demo data moves with the calendar and has its busy day", () => {
  const now = Date.parse("2027-02-10T18:00:00Z");
  const demo = demoSnapshot(now);
  const days = [...m.byDay(demo.jobs).values()];
  expect(todayAt(now)).toBe("2027-02-10");
  expect(Math.max(...days.map((d) => d.applied))).toBe(49);
  expect(demo.jobs.every((j) => !j.applied_on || j.applied_on <= "2027-02-10")).toBe(true);
  expect(weekStart("2027-02-10")).toBe("2027-02-08");
});
