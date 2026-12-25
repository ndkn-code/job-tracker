import type { Job } from "./board.ts";
import { addDays, daysBetween, weekStart } from "./dates.ts";

/**
 * Sums of the per-job flags that SQL computed. What counts as applied, replied and so on is decided in
 * migrations/002_views.sql, and test/board.test.ts checks that both sides agree.
 */
export const MIN_GROUP = 10;
export const FOLLOW_UP_DAYS = 14;

export type Tab = "waiting" | "follow_up" | "replied" | "closed";
export type Filters = { tracks: string[]; from: string; to: string; backfilled: boolean };
export const NO_FILTERS: Filters = { tracks: [], from: "", to: "", backfilled: true };

export function applyFilters(jobs: Job[], f: Filters): Job[] {
  return jobs.filter(
    (j) =>
      (f.backfilled || !j.is_backfilled) &&
      (!f.tracks.length || j.tracks.some((t) => f.tracks.includes(t))) &&
      (!f.from || (j.applied_on !== null && j.applied_on >= f.from)) &&
      (!f.to || (j.applied_on !== null && j.applied_on <= f.to)),
  );
}

const count = (jobs: Job[], test: (j: Job) => boolean) => jobs.reduce((n, j) => n + (test(j) ? 1 : 0), 0);

/** Percent with one decimal, or null for groups too small to rate. */
export const rate = (part: number, whole: number) =>
  whole >= MIN_GROUP ? Math.round((1000 * part) / whole) / 10 : null;

export const isDue = (j: Job, today: string) => j.follow_up_on !== null && j.follow_up_on <= today;

export function tabOf(j: Job, today: string): Tab | null {
  if (j.phase === "open") return isDue(j, today) ? "follow_up" : "waiting";
  return j.phase;
}

/** Days since applying while no reply has come, or null when that does not apply or is unknown. */
export const daysWaiting = (j: Job, today: string) =>
  j.phase === "open" && j.applied_on ? Math.max(0, daysBetween(j.applied_on, today)) : null;

/** Days from applying to the first recorded reply, when both dates are known and in order. */
export function daysToReply(j: Job): number | null {
  if (!j.applied_on || !j.first_reply_on) return null;
  const days = daysBetween(j.applied_on, j.first_reply_on);
  return days >= 0 ? days : null;
}

export function totals(jobs: Job[], today: string) {
  const week = weekStart(today);
  const soon = addDays(today, 7);
  return {
    applied: count(jobs, (j) => j.applied),
    replied: count(jobs, (j) => j.replied),
    positive: count(jobs, (j) => j.positive_reply),
    offers: count(jobs, (j) => j.offer),
    interviewing: count(jobs, (j) => j.interviewing),
    assessments: count(jobs, (j) => j.status === "Assessment"),
    thisWeek: count(jobs, (j) => j.applied && j.applied_on !== null && j.applied_on >= week && j.applied_on < addDays(week, 7)),
    dateUnknown: count(jobs, (j) => j.applied && j.applied_on === null),
    due: count(jobs, (j) => isDue(j, today)),
    dueSoon: count(jobs, (j) => j.follow_up_on !== null && j.follow_up_on > today && j.follow_up_on <= soon),
  };
}

export function funnel(jobs: Job[]) {
  const applied = count(jobs, (j) => j.applied);
  const stages: [string, number][] = [
    ["Applied", applied],
    ["Replied", count(jobs, (j) => j.replied)],
    ["Positive reply", count(jobs, (j) => j.positive_reply)],
    ["Offer", count(jobs, (j) => j.offer)],
  ];
  return stages.map(([stage, n]) => ({ stage, jobs: n, pct: rate(n, applied) }));
}

export type GroupBy = "site" | "track" | "outreach";
export type Group = { name: string; applied: number; replied: number; positive: number; rate: number | null };

export function groupsOf(j: Job, by: GroupBy): string[] {
  if (by === "track") return j.tracks;
  if (by === "outreach") return [j.has_outreach ? "Outreach sent" : "No outreach"];
  return [j.site];
}

/** Largest first. A job with several tracks counts under each. */
export function groupBy(jobs: Job[], by: GroupBy): Group[] {
  const groups = new Map<string, Group>();
  for (const j of jobs) {
    if (!j.applied) continue;
    for (const name of groupsOf(j, by)) {
      const g = groups.get(name) ?? { name, applied: 0, replied: 0, positive: 0, rate: null };
      g.applied += 1;
      if (j.replied) g.replied += 1;
      if (j.positive_reply) g.positive += 1;
      groups.set(name, g);
    }
  }
  return [...groups.values()]
    .map((g) => ({ ...g, rate: rate(g.replied, g.applied) }))
    .sort((a, b) => b.applied - a.applied || a.name.localeCompare(b.name));
}

export type Day = { day: string; applied: number; replies: number; followUps: number };

/** Applications, first replies and follow-ups by day. */
export function byDay(jobs: Job[]): Map<string, Day> {
  const days = new Map<string, Day>();
  const at = (day: string) => {
    let d = days.get(day);
    if (!d) days.set(day, (d = { day, applied: 0, replies: 0, followUps: 0 }));
    return d;
  };
  for (const j of jobs) {
    if (j.applied && j.applied_on) at(j.applied_on).applied += 1;
    if (j.first_reply_on) at(j.first_reply_on).replies += 1;
    if (j.follow_up_on) at(j.follow_up_on).followUps += 1;
  }
  return days;
}

export type Week = { start: string; applied: number; replied: number };

/** The last `n` Monday weeks ending with this one. `replied` counts jobs sent that week that got a reply. */
export function byWeek(jobs: Job[], today: string, n: number): Week[] {
  const first = addDays(weekStart(today), -7 * (n - 1));
  const weeks = Array.from({ length: n }, (_, i): Week => ({ start: addDays(first, i * 7), applied: 0, replied: 0 }));
  for (const j of jobs) {
    if (!j.applied || !j.applied_on) continue;
    const week = weeks[daysBetween(first, weekStart(j.applied_on)) / 7];
    if (!week) continue;
    week.applied += 1;
    if (j.replied) week.replied += 1;
  }
  return weeks;
}

/** Where the applied jobs of one track stand now. */
export function outcomes(jobs: Job[]) {
  const applied = jobs.filter((j) => j.applied);
  const now = (s: string) => count(applied, (j) => j.status === s);
  const rows = [
    { name: "Waiting", jobs: count(applied, (j) => j.phase === "open") },
    { name: "Assessment", jobs: now("Assessment") },
    { name: "Interviewing", jobs: now("Interviewing") },
    { name: "Rejected", jobs: now("Rejected") },
    { name: "Offer", jobs: now("Offer") },
  ];
  const rest = applied.length - rows.reduce((n, r) => n + r.jobs, 0);
  return rest ? [...rows, { name: "Other", jobs: rest }] : rows;
}

export const STALE_HOURS = 3;
export const isStale = (lastOk: string | null, now: number) =>
  lastOk === null || now - Date.parse(lastOk) > STALE_HOURS * 3_600_000;

/** A spreadsheet must not run a cell as a formula, so risky first characters get a quote mark. */
export function toCsv(jobs: Job[], today: string): string {
  const cell = (v: string | number | null) => {
    const s = v === null ? "" : String(v);
    return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replaceAll('"', '""')}"`;
  };
  const header = ["ID", "Company", "Role", "Location", "Track", "Applied", "Days waiting", "Follow-up due", "Job site", "Outreach", "Status", "Backfilled"];
  const rows = jobs.map((j) => [
    j.identifier, j.company, j.role, j.location, j.tracks.join("; "), j.applied_on ?? "Date unknown",
    daysWaiting(j, today), j.follow_up_on, j.site, j.outreach, j.status, j.is_backfilled ? "yes" : "no",
  ]);
  return [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
