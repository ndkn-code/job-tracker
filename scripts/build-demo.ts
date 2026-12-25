/**
 * Builds lib/demo/snapshot.json: invented companies run through the real sync, history loader and views in
 * an in-process Postgres. The app moves the dates so that "today" is always today.
 */
import { writeFileSync } from "node:fs";
import { readBoard } from "../lib/board.ts";
import { addDays, daysBetween } from "../lib/dates.ts";
import { loadHistory, parseHistory } from "../lib/history.ts";
import { FakePlane, type FakeItem } from "../test/fake-plane.ts";
import { sync, testDb } from "../test/helpers.ts";

const TODAY = "2026-03-31"; // the fixed day in test/helpers.ts
let seed = 20260331;
const random = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
// Its own sequence, so that adding these facts left the rest of the invented data as it was.
let factSeed = 77;
const chance = () => {
  factSeed = (factSeed * 1664525 + 1013904223) % 4294967296;
  return factSeed / 4294967296;
};
const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)];
const weighted = <T>(list: readonly (readonly [T, number])[]) => {
  let r = random() * list.reduce((n, [, w]) => n + w, 0);
  return list.find(([, w]) => (r -= w) < 0)![0];
};

const FIRST = ["Alder", "Brightwell", "Cobalt", "Driftline", "Emberly", "Fernhollow", "Glasswing", "Harborlight", "Inkwell", "Juniper", "Kestrel", "Larkspur", "Mosswood", "Northlane", "Oakhaven", "Pinecrest", "Quillon", "Ridgeway", "Silverbirch", "Tidemark", "Umberly", "Vantry", "Willowmere", "Yarrow", "Zephyrine"];
const SECOND = ["Health", "Labs", "Systems", "Foods", "Freight", "Analytics", "Bank", "Robotics", "Energy", "Studio"];
const PLACES = ["Austin, TX", "Dallas, TX", "Houston, TX", "Chicago, IL", "Remote", "Remote", "New York, NY", "Denver, CO"];
const ROLES: Record<string, string[]> = {
  "APM-PM": ["Associate Product Manager", "Product Manager I", "Product Analyst"],
  "Data Analyst": ["Data Analyst", "Junior Data Analyst", "Reporting Analyst", "Analytics Associate"],
  "Business Analyst": ["Business Analyst", "Operations Analyst", "Business Systems Analyst"],
  "Data Scientist": ["Data Scientist I", "Associate Data Scientist"],
};
const HOSTS = [["boards.greenhouse.io", 30], ["jobs.ashbyhq.com", 20], ["demo.wd1.myworkdayjobs.com", 18], ["jobs.lever.co", 12], ["www.linkedin.com", 11], ["careers-demo.icims.com", 5], ["jobs.smartrecruiters.com", 4], ["careers.example.test", 5]] as const;

const names = FIRST.flatMap((a) => SECOND.map((b) => `${a} ${b}`)).map((n) => [random(), n] as const).sort((a, b) => a[0] - b[0]).map(([, n]) => n);
const items: FakeItem[] = [];
const history = ["identifier,status,changed_on"];

/** Most jobs have a posting date, and about half of those have both times. */
function dates(start: string | null): string {
  const roll = chance();
  if (!start || roll < 0.2) return "";
  const two = (n: number) => String(n).padStart(2, "0");
  if (roll < 0.62) {
    const applied = Date.parse(`${start}T${two(15 + Math.floor(chance() * 9))}:${two(Math.floor(chance() * 60))}:00Z`);
    const hours = [3, 9, 17, 22, 30, 41, 66, 120, 260][Math.floor(chance() * 9)] + chance();
    return `<p>Posted: ${new Date(applied - hours * 3_600_000).toISOString()}</p><p>Applied: ${new Date(applied).toISOString()}</p>`;
  }
  return `<p>Posted: ${addDays(start, -[0, 0, 1, 1, 2, 4, 6, 9, 16][Math.floor(chance() * 9)])}</p>`;
}

function add(state: string, start: string | null, moves: [string, string][] = [], extra: string[] = []) {
  const n = 101 + items.length;
  const track = weighted([["Data Analyst", 40], ["APM-PM", 26], ["Business Analyst", 22], ["Data Scientist", 7], ["", 5]]);
  const labels = [...(track ? [track] : []), ...extra];
  if (track === "Data Analyst" && random() < 0.18) labels.push("Business Analyst");
  if (chance() < 0.07) labels.push("referral");
  const resume = chance();
  if (resume < 0.38) labels.push("resume: tailored");
  else if (resume < 0.84) labels.push("resume: master");
  items.push({
    n, state, start, labels,
    name: `${names[items.length]} - ${pick(ROLES[track] ?? ["Strategy Associate", "Program Coordinator"])} (${pick(PLACES)})`,
    html: `<a href="https://${weighted(HOSTS)}/jobs/${n}">Posting</a>${dates(start)}`,
  });
  for (const [status, on] of moves) history.push(`DEMO-${n},${status},${on}`);
}

function applied(ago: number) {
  const start = addDays(TODAY, -ago);
  const outreach = random() < 0.24;
  const extra = outreach ? [random() < 0.35 ? "outreach: replied" : "outreach: sent"] : [];
  if (ago > 48) extra.push("backfill (old board)");
  const moves: [string, string][] = [["Submitted", start]];
  let day = ago;
  const move = (status: string, min: number, spread: number) => {
    const next = day - min - Math.floor(random() * spread);
    if (next < 0) return false;
    day = next;
    moves.push([status, addDays(TODAY, -day)]);
    return true;
  };
  const luck = random() - (outreach ? 0.08 : 0);
  if (luck < 0.1) {
    if (move("Assessment", 3, 6) && random() < 0.65 && move("Interviewing", 3, 7)) {
      const end = random();
      if (end < 0.12) move("Offer", 7, 6);
      else if (end < 0.5) move("Rejected", 5, 8);
    }
  } else if (luck < 0.15) move("Interviewing", 4, 8);
  else if (luck < 0.36) move("Rejected", 2, 16);
  else if (luck < 0.38) move("Withdrawn", 2, 10);
  add(moves.at(-1)![0], start, moves, extra);
}

// Days before today, with how many applications went out. One heavy day of 49.
const PLAN: Record<number, number> = {
  0: 3, 1: 6, 2: 4, 3: 1, 5: 8, 6: 49, 7: 11, 8: 5, 9: 2, 12: 7, 13: 9, 14: 4, 15: 3, 16: 2, 19: 6, 20: 3, 21: 5, 22: 2,
  26: 4, 27: 3, 29: 5, 30: 2, 33: 4, 35: 3, 37: 2, 40: 3, 42: 2, 44: 4, 47: 1, 50: 3, 54: 2, 58: 3, 61: 2, 66: 2, 71: 1, 75: 2,
};
for (const [ago, n] of Object.entries(PLAN)) for (let i = 0; i < n; i++) applied(Number(ago));
add("Submitted", null, [], ["backfill (old board)"]);
add("Rejected", null, [], ["backfill (old board)"]);
for (const [state, n] of [["Found", 14], ["Needs Jack", 3], ["Approved", 5], ["Skipped", 9], ["Ghosted", 1]] as const) {
  for (let i = 0; i < n; i++) add(state, null);
}

const db = await testDb();
await sync(db, new FakePlane(items));
await loadHistory(db, parseHistory(history.join("\n")));
// The sync dates a change on the day it sees it, which here is always the same day, so these are written directly.
const insert = (fact: string, from: string | null, to: string, where: string, ago: string) =>
  db.query(`insert into fact_changes (application_id, fact, from_value, to_value, changed_on)
    select id, $1, $2, $3, date '${TODAY}' - (${ago}) from applications where applied_on is not null and ${where}`, [fact, from, to]);
await insert("outreach", null, "sent", "outreach <> 'none' and applied_on > date '2026-03-14'", "greatest(0, (date '2026-03-31' - applied_on) - 1)");
await insert("outreach", "sent", "replied", "outreach = 'replied' and applied_on > date '2026-03-14'", "greatest(0, (date '2026-03-31' - applied_on) - 3)");
await insert("referral", null, "yes", "referral and applied_on > date '2026-03-14'", "(date '2026-03-31' - applied_on) / 2");
await insert("resume", null, "tailored", "resume = 'tailored' and applied_on > date '2026-03-25'", "date '2026-03-31' - applied_on");
await db.query("update applications set added_on = applied_on where applied_on > date '2026-03-14'");
await db.query("update applications set added_on = date '2026-03-31' - (right(identifier, 1)::int) where status in ('Found', 'Needs Jack', 'Approved')");
const { jobs } = await readBoard(db);
await db.close();
const file = new URL("../lib/demo/snapshot.json", import.meta.url);
writeFileSync(file, `{"today":"${TODAY}","jobs":[\n${jobs.map((j) => JSON.stringify(j)).join(",\n")}\n]}\n`);
console.log(`${jobs.length} jobs, ${daysBetween(jobs.filter((j) => j.applied_on).at(-1)!.applied_on!, TODAY)} days`);
