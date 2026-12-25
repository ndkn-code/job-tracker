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
    ["outreach", "metric_by_outreach", "case contact when 'referral' then 'Referral' when 'outreach' then 'Outreach sent' else 'None' end"],
    ["resume", "metric_by_resume", "case resume when 'tailored' then 'Tailored' when 'master' then 'Generic' else 'Not recorded' end"],
    ["speed", "metric_by_speed", "case speed when 'within_24h' then 'Within 24 hours' when 'within_48h' then '24 to 48 hours' when 'within_7d' then '2 to 7 days' when 'over_7d' then 'Over 7 days' else 'Unknown' end"],
  ] as const) {
    expect(sorted(m.groupBy(jobs, by))).toEqual(sorted(await db.query(`select ${name} as name, ${columns} from ${view}`)));
  }

  const speed = m.speedTotals(jobs);
  expect(speed.medianDays).not.toBeNull();
  expect(speed.within48Rate).not.toBeNull();
  expect([speed]).toEqual(await db.query(`select known::int, no_posted_date::int as "noPostingDate", no_applied_date::int as "noAppliedDate",
    within_48h::int as within48, within_48h_replied::int as "within48Replied", within_48h_reply_rate::float as "within48Rate",
    median_days::float as "medianDays" from metric_speed_totals`));
  const applied = jobs.filter((j) => j.applied).length;
  expect(speed.known + speed.noPostingDate + speed.noAppliedDate).toBe(applied);
  for (const by of ["speed", "resume", "outreach"] as const) expect(m.groupBy(jobs, by).reduce((n, g) => n + g.applied, 0)).toBe(applied);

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
  expect(only({ speeds: ["within_24h", "within_48h"] }).filter((j) => /^DEMO-\d{1,2}$/.test(j.identifier)).map((j) => j.identifier).sort()).toEqual(["DEMO-1", "DEMO-2", "DEMO-3", "DEMO-9"]);
  expect(only({ speeds: ["unknown"] }).every((j) => j.applied && j.speed === "unknown")).toBe(true);
  expect(only({ resumes: ["master"] }).every((j) => j.resume === "master")).toBe(true);
  const range = only({ from: "2026-03-09", to: "2026-03-10" });
  expect(range.length).toBeGreaterThan(0);
  expect(range.every((j) => j.applied_on === "2026-03-09" || j.applied_on === "2026-03-10")).toBe(true);
});

test("CSV quotes cells and disarms formulas", () => {
  const evil: Job = { ...job("DEMO-1"), company: '=HYPERLINK("x")', role: 'A "B", C' };
  const [, row] = m.toCsv([evil], TODAY).split("\r\n");
  expect(row).toContain('"2026-03-02","Within 24 hours","","Tailored","no"');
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

test("opening the page starts a sync only when the data is over an hour old, and a failing one is not repeated", () => {
  const now = Date.parse("2026-03-31T12:00:00Z");
  const ago = (minutes: number) => now - minutes * 60_000;
  const iso = (minutes: number) => new Date(ago(minutes)).toISOString();
  expect(m.shouldAutoSync(iso(60), 0, now)).toBe(false);
  expect(m.shouldAutoSync(iso(61), 0, now)).toBe(true);
  expect(m.shouldAutoSync(null, 0, now)).toBe(true);
  expect(m.shouldAutoSync(iso(300), ago(5), now)).toBe(false); // tried five minutes ago and it did not help
  expect(m.shouldAutoSync(iso(300), ago(61), now)).toBe(true);
  expect(m.shouldAutoSync(iso(300), now + 9e9, now)).toBe(true); // a clock that was wrong must not block it forever
});
