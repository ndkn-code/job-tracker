import { afterEach, beforeEach, expect, test } from "vitest";
import { afterPosting, jobEvents, recentActivity } from "../lib/activity.ts";
import { type Job, readBoard } from "../lib/board.ts";
import { FakePlane } from "./fake-plane.ts";
import { ITEMS } from "./fixtures.ts";
import { sync, testDb } from "./helpers.ts";

const TODAY = "2026-03-31";
let db: Awaited<ReturnType<typeof testDb>>;
beforeEach(async () => void (db = await testDb()));
afterEach(() => db.close());
const copy = () => new FakePlane(ITEMS.map((i) => ({ ...i, labels: [...(i.labels ?? [])] })));
const changes = () => db.query("select fact, from_value as f, to_value as t, changed_on::text as d from fact_changes order by id");
const job = async (id: string) => (await readBoard(db)).jobs.find((j) => j.identifier === id)!;
const titles = (j: Job) => {
  const e = jobEvents(j, TODAY);
  return [e.upcoming, e.dated, e.undated].map((list) => list.map((x) => [x.on, x.title, x.detail].filter(Boolean).join(" | ")));
};

/** The database as the version before migration 007 left it: rows exist, none of the new facts were read. */
async function asBefore007() {
  await db.query("update applications set facts_since = null, added_on = null, resume = null, referral = false, posted_on = null, posted_at = null, applied_at = null");
}

test("the first sync after shipping is a baseline: no changes and nothing added", async () => {
  await sync(db, copy());
  await asBefore007();
  const plane = copy();
  plane.items[2].labels!.push("outreach: sent"); // set while the older version was still running
  await sync(db, plane);
  expect(await changes()).toEqual([]);
  expect(await db.query("select count(*)::int as n from applications where facts_since is null or added_on is not null")).toEqual([{ n: 0 }]);
  expect((await job("DEMO-3")).resume).toBe("tailored");
  expect(titles(await job("DEMO-3"))).toEqual([
    ["2026-04-01 | Follow-up due | in 1 day"],
    ["2026-03-18 | Applied | 17 hours after posting", "2026-03-17 | Job posted"],
    ["Resume recorded: tailored", "Outreach sent"],
  ]);
  await sync(db, plane);
  expect(await changes()).toEqual([]);
});

test("later changes are recorded once, on the day the sync saw them", async () => {
  const plane = copy();
  await sync(db, plane);
  plane.items[0].labels = ["Data Analyst", "referral", "resume: master", "outreach: sent"];
  await sync(db, plane);
  await sync(db, plane);
  plane.items[0].labels = ["Data Analyst", "referral", "outreach: replied"];
  await sync(db, plane);
  expect(await changes()).toEqual([
    { fact: "referral", f: null, t: "yes", d: TODAY }, { fact: "resume", f: "tailored", t: "master", d: TODAY },
    { fact: "outreach", f: null, t: "sent", d: TODAY }, { fact: "resume", f: "master", t: null, d: TODAY },
    { fact: "outreach", f: "sent", t: "replied", d: TODAY },
  ]);
  const [, dated, undated] = titles(await job("DEMO-1"));
  expect(dated).toEqual([
    `${TODAY} | Outreach replied`, `${TODAY} | Resume no longer recorded`, `${TODAY} | Outreach sent`,
    `${TODAY} | Resume changed to generic`, `${TODAY} | Referral added`, "2026-03-02 | Applied | the day it was posted", "2026-03-02 | Job posted",
  ]);
  expect(undated).toEqual(["Resume recorded: tailored"]); // the value from before recording began
  await expect(db.query("delete from fact_changes")).rejects.toThrow("append only");
});

test("a brand new job is added, and its first values are not changes", async () => {
  const plane = copy();
  await sync(db, plane);
  plane.items.push({ n: 40, name: "Quince Test Co - Analyst", state: "Found", labels: ["referral"], start: null });
  await sync(db, plane);
  expect(await changes()).toEqual([]);
  expect(titles(await job("DEMO-40"))).toEqual([[], [`${TODAY} | Added | Found · Referral added`], []]);
  plane.items.at(-1)!.state = "Submitted";
  plane.items.at(-1)!.start = TODAY;
  await sync(db, plane);
  expect(titles(await job("DEMO-40"))[1]).toEqual([`${TODAY} | Applied`, `${TODAY} | Added | Found · Referral added`]);
});

test("a sync that fails records nothing", async () => {
  const plane = copy();
  await sync(db, plane);
  plane.items[0].labels!.push("referral");
  await db.query("alter table applications add constraint boom check (not (identifier = 'DEMO-1' and referral)) not valid");
  expect(await sync(db, plane)).toEqual({ status: "failed", code: "database" });
  expect(await changes()).toEqual([]);
});

test("recent activity is newest first, without postings, undated values or future days", async () => {
  await sync(db, copy());
  const { jobs } = await readBoard(db);
  const list = recentActivity(jobs, TODAY);
  expect(list.map((e) => e.on)).toEqual(list.map((e) => e.on).sort().reverse());
  expect(list).toHaveLength(9); // jobs 1 to 7, 9 and 15. Job 10 was withdrawn and has no history here, so it was not applied
  expect(new Set(list.map((e) => e.kind))).toEqual(new Set(["applied"]));
});

test("time after posting", () => {
  const say = (hours_to_apply: number | null, days_to_apply: number | null) => afterPosting({ hours_to_apply, days_to_apply } as Job);
  expect([say(0.4, 0), say(1, 0), say(47.9, 2), say(48, 2), say(null, 0), say(null, 1), say(null, null)]).toEqual([
    "less than an hour after posting", "1 hour after posting", "47 hours after posting", "2 days after posting",
    "the day it was posted", "1 day after posting", "",
  ]);
});
