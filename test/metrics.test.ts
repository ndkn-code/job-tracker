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

test("by referral and outreach: a referral wins", async () => {
  expect(await db.query(`select contact, ${COLUMNS} from metric_by_outreach order by 1`)).toEqual([
    { contact: "none", applied: 8, replied: 2, positive: 2, rate: null },
    { contact: "outreach", applied: 1, replied: 1, positive: 1, rate: null },
    { contact: "referral", applied: 2, replied: 2, positive: 1, rate: null },
  ]);
});

test("by resume: both labels on job 4 count as not recorded", async () => {
  expect(await db.query(`select resume, ${COLUMNS} from metric_by_resume order by 1`)).toEqual([
    { resume: "master", applied: 1, replied: 0, positive: 0, rate: null },
    { resume: "not_recorded", applied: 8, replied: 5, positive: 4, rate: null },
    { resume: "tailored", applied: 2, replied: 0, positive: 0, rate: null },
  ]);
});

test("by speed", async () => {
  // Real hours: 3 is 17.5 hours, although the next day, and 9 is exactly 48. Unknown: 6 (posted after applying),
  // 7 and 15 (cannot be read), 8 (no applied date), 10 (no line).
  expect(await db.query(`select speed, ${COLUMNS} from metric_by_speed order by speed collate "C"`)).toEqual([
    { speed: "over_7d", applied: 1, replied: 1, positive: 1, rate: null },
    { speed: "unknown", applied: 5, replied: 2, positive: 2, rate: null },
    { speed: "within_24h", applied: 2, replied: 0, positive: 0, rate: null },
    { speed: "within_48h", applied: 2, replied: 1, positive: 1, rate: null },
    { speed: "within_7d", applied: 1, replied: 1, positive: 0, rate: null },
  ]);
  expect(await db.query(`select known::int, no_posted_date::int, no_applied_date::int, within_48h::int, within_48h_replied::int,
    within_48h_reply_rate, median_days from metric_speed_totals`)).toEqual([
    { known: 6, no_posted_date: 4, no_applied_date: 1, within_48h: 4, within_48h_replied: 1, within_48h_reply_rate: null, median_days: null },
  ]);
});

const T = "2026-03-10T15:00:00Z";
test.each([
  // Both times known: real hours, and each limit belongs to the shorter bucket.
  ["2026-03-10", T, "2026-03-10", T, "within_24h"],
  ["2026-03-09", "2026-03-09T15:00:00Z", "2026-03-10", T, "within_24h"],
  ["2026-03-09", "2026-03-09T14:59:59Z", "2026-03-10", T, "within_48h"],
  ["2026-03-08", "2026-03-08T15:00:00Z", "2026-03-10", T, "within_48h"],
  ["2026-03-08", "2026-03-08T14:59:59Z", "2026-03-10", T, "within_7d"],
  ["2026-03-03", "2026-03-03T15:00:00Z", "2026-03-10", T, "within_7d"],
  ["2026-03-03", "2026-03-03T14:59:59Z", "2026-03-10", T, "over_7d"],
  ["2026-03-10", "2026-03-10T15:00:01Z", "2026-03-10", T, "unknown"],
  // A date on either side: calendar days.
  ["2026-03-10", null, "2026-03-10", null, "within_24h"],
  ["2026-03-10", null, "2026-03-10", T, "within_24h"],
  ["2026-03-09", "2026-03-09T23:00:00Z", "2026-03-10", null, "within_48h"],
  ["2026-03-08", null, "2026-03-10", null, "within_7d"],
  ["2026-03-03", null, "2026-03-10", null, "within_7d"],
  ["2026-03-02", null, "2026-03-10", null, "over_7d"],
  ["2026-03-11", null, "2026-03-10", null, "unknown"],
  [null, null, "2026-03-10", T, "unknown"],
  ["2026-03-10", T, null, null, "unknown"],
])("speed of posted %s %s, applied %s %s is %s", async (postedOn, postedAt, appliedOn, appliedAt, speed) => {
  expect(await db.query("select application_speed($1::date, $2::timestamptz, $3::date, $4::timestamptz) as speed", [postedOn, postedAt, appliedOn, appliedAt])).toEqual([{ speed }]);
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
