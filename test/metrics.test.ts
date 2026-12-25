import { afterAll, beforeAll, expect, test } from "vitest";
import { loadHistory, parseHistory } from "../lib/history.ts";
import { FakePlane } from "./fake-plane.ts";
import { HISTORY, ITEMS } from "./fixtures.ts";
import { sync, testDb } from "./helpers.ts";

let db: Awaited<ReturnType<typeof testDb>>;
beforeAll(async () => {
  db = await testDb();
  await sync(db, new FakePlane(ITEMS));
  expect(await loadHistory(db, parseHistory(HISTORY))).toEqual({ added: 6, alreadyLoaded: 0, unmatchedLines: [] });
});
afterAll(() => db.close());

/** Every number below was counted by hand from fixtures.ts. */
test("totals", async () => {
  // Applied: 1-10 and 15. Not 11 (withdrawn before applying), 12, 13, 14, 16.
  // Replied: 4, 5, 6, 7, 9. Positive: 5, 6, 7 (interviewed, then rejected), 9. No date: 8.
  expect(await db.query(`select jobs::int, applied::int, replied::int, positive_replies::int, interviewing::int,
    offers::int, applied_date_unknown::int, no_longer_in_plane::int from metric_totals`)).toEqual([
    { jobs: 16, applied: 11, replied: 5, positive_replies: 4, interviewing: 1, offers: 1, applied_date_unknown: 1, no_longer_in_plane: 0 },
  ]);
});

test("applications per day and per Monday week", async () => {
  expect(await db.query("select day::text, applied::int from metric_applied_by_day order by day")).toEqual([
    { day: "2026-03-01", applied: 1 }, { day: "2026-03-02", applied: 2 }, { day: "2026-03-03", applied: 1 },
    { day: "2026-03-09", applied: 2 }, { day: "2026-03-10", applied: 2 },
    { day: "2026-03-17", applied: 1 }, { day: "2026-03-18", applied: 1 },
  ]);
  expect(await db.query("select week_start::text as w, applied::int from metric_applied_by_week order by 1")).toEqual([
    { w: "2026-02-23", applied: 1 }, { w: "2026-03-02", applied: 3 },
    { w: "2026-03-09", applied: 4 }, { w: "2026-03-16", applied: 2 },
  ]);
});

test("funnel", async () => {
  expect(await db.query("select stage, jobs::int, pct_of_applied::float as pct from metric_funnel order by position")).toEqual([
    { stage: "Applied", jobs: 11, pct: 100 }, { stage: "Replied", jobs: 5, pct: 45.5 },
    { stage: "Positive reply", jobs: 4, pct: 36.4 }, { stage: "Offer", jobs: 1, pct: 9.1 },
  ]);
});

const COLUMNS = "applied::int, replied::int, positive_replies::int as positive, reply_rate::float as rate";

test("by track: two tracks count under each, and small groups have no rate", async () => {
  expect(await db.query(`select track, ${COLUMNS} from metric_by_track order by track`)).toEqual([
    { track: "Business Analyst", applied: 1, replied: 0, positive: 0, rate: null },
    { track: "Data Analyst", applied: 10, replied: 5, positive: 4, rate: 50 },
    { track: "Unlabeled", applied: 1, replied: 0, positive: 0, rate: null },
  ]);
});

test("by site", async () => {
  expect(await db.query(`select site, ${COLUMNS} from metric_by_site order by site collate "C"`)).toEqual([
    { site: "Ashby", applied: 1, replied: 0, positive: 0, rate: null },
    { site: "Greenhouse", applied: 5, replied: 3, positive: 2, rate: null },
    { site: "Lever", applied: 1, replied: 0, positive: 0, rate: null },
    { site: "LinkedIn", applied: 1, replied: 1, positive: 1, rate: null },
    { site: "Other", applied: 1, replied: 0, positive: 0, rate: null },
    { site: "SmartRecruiters", applied: 1, replied: 0, positive: 0, rate: null },
    { site: "Workday", applied: 1, replied: 1, positive: 1, rate: null },
  ]);
});

test("by outreach", async () => {
  expect(await db.query(`select has_outreach, ${COLUMNS} from metric_by_outreach order by 1`)).toEqual([
    { has_outreach: false, applied: 9, replied: 3, positive: 3, rate: null },
    { has_outreach: true, applied: 2, replied: 2, positive: 1, rate: null },
  ]);
});

test("follow-up list starts at exactly 14 days, oldest first", async () => {
  // Job 2 is 14 days old. Job 3 is 13. Job 8 has no date.
  expect(await db.query("select identifier, days_waiting from follow_up_list order by days_waiting desc, identifier")).toEqual([
    { identifier: "DEMO-15", days_waiting: 30 }, { identifier: "DEMO-1", days_waiting: 29 },
    { identifier: "DEMO-2", days_waiting: 14 },
  ]);
});

test("last sync turns stale after 3 hours", async () => {
  const stale = async () => (await db.query("select is_stale from last_successful_sync"))[0].is_stale;
  expect(await stale()).toBe(false);
  await db.query("update sync_runs set finished_at = now() - interval '181 minutes'");
  expect(await stale()).toBe(true);
});

test("history loads once, links from and to, and reports unmatched lines", async () => {
  expect(await loadHistory(db, parseHistory(`${HISTORY}DEMO-999,Submitted,2026-03-01\n`))).toEqual({
    added: 0, alreadyLoaded: 6, unmatchedLines: [8],
  });
  expect(await db.query(`select from_status, to_status from status_changes c join applications a
    on a.id = c.application_id where identifier = 'DEMO-7' order by changed_on`)).toEqual([
    { from_status: null, to_status: "Submitted" }, { from_status: "Submitted", to_status: "Interviewing" },
    { from_status: "Interviewing", to_status: "Rejected" },
  ]);
});

test("a bad CSV is refused with line numbers only", () => {
  const bad = "identifier,status,changed_on\r\nDEMO-1,Sumbitted,2026-03-01\r\nDEMO-1,Offer,2026-02-30\r\nsecret,Offer,2026-03-01";
  expect(() => parseHistory(bad)).toThrow("line 2: unknown status\nline 3: bad date, use YYYY-MM-DD\nline 4: bad identifier");
  expect(() => parseHistory("a,b\n")).toThrow("line 1");
  expect(() => parseHistory("identifier,status,changed_on\nDEMO-1,Offer,2026-04-01", "2026-03-31")).toThrow("line 2: the date is in the future");
});
