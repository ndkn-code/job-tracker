import type { FactChange, Job } from "./board.ts";
import { daysBetween } from "./dates.ts";

export type EventKind = "due" | "posted" | "added" | "applied" | "status" | "referral" | "resume" | "outreach";
/** `on` is null when the value was already there before changes were recorded, or its date is unknown. */
export type JobEvent = { kind: EventKind; on: string | null; title: string; detail?: string; from?: string | null; status?: string };

const many = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;
export const RESUME_NAMES = { tailored: "Tailored", master: "Generic", not_recorded: "Not recorded" } as const;

/** "19 hours after posting", or whole days when only dates are known. Empty when unknown. */
export function afterPosting(j: Job): string {
  if (j.hours_to_apply !== null && j.hours_to_apply < 48) {
    const hours = Math.floor(j.hours_to_apply);
    return hours < 1 ? "less than an hour after posting" : `${many(hours, "hour")} after posting`;
  }
  if (j.hours_to_apply !== null) return `${many(Math.floor(j.hours_to_apply / 24), "day")} after posting`;
  if (j.days_to_apply === null) return "";
  return j.days_to_apply === 0 ? "the day it was posted" : `${many(j.days_to_apply, "day")} after posting`;
}

function describe({ fact, from, to }: Pick<FactChange, "fact" | "from" | "to">): string {
  if (fact === "referral") return to ? "Referral added" : "Referral removed";
  if (fact === "resume") {
    if (!to) return "Resume no longer recorded";
    return `${from ? "Resume changed to" : "Resume recorded:"} ${RESUME_NAMES[to as "tailored" | "master"].toLowerCase()}`;
  }
  if (to === "replied") return "Outreach replied";
  if (to === "sent") return from === "replied" ? "Outreach reply removed" : "Outreach sent";
  return "Outreach removed";
}

/** What a job already held when its changes began to be recorded: the first "from", or the value it still has. */
function baseline(j: Job) {
  const now = { referral: j.referral ? "yes" : null, resume: j.resume === "not_recorded" ? null : j.resume, outreach: j.outreach === "none" ? null : j.outreach };
  return (["referral", "resume", "outreach"] as const).flatMap((fact) => {
    const first = j.changes.find((c) => c.fact === fact);
    const value = first ? first.from : now[fact];
    return value ? [describe({ fact, from: null, to: value })] : [];
  });
}

/** Everything known about one job, newest first. Undated entries come last. */
export function jobEvents(j: Job, today: string): { upcoming: JobEvent[]; dated: JobEvent[]; undated: JobEvent[] } {
  // Written in the order things happen, so that a day with several entries reads correctly once reversed.
  const dated: JobEvent[] = [];
  const undated: JobEvent[] = [];
  if (j.posted_on) dated.push({ kind: "posted", on: j.posted_on, title: "Job posted" });
  const held = baseline(j);
  if (j.added_on) {
    const first = j.history[0]?.from ?? (j.history.length ? null : j.status);
    dated.push({ kind: "added", on: j.added_on, title: "Added", detail: [first, ...held].filter(Boolean).join(" · ") || undefined });
  } else {
    undated.push(...held.map((title): JobEvent => ({ kind: title.startsWith("Ref") ? "referral" : title.startsWith("Res") ? "resume" : "outreach", on: null, title })));
  }
  if (j.applied) {
    const entry: JobEvent = { kind: "applied", on: j.applied_on, title: "Applied", detail: afterPosting(j) || undefined };
    if (j.applied_on) dated.push(entry);
    else undated.unshift(entry);
  }
  for (const h of j.history) {
    // The application itself is already an entry on that day.
    if (h.to === "Submitted" && h.on === j.applied_on) continue;
    dated.push({ kind: "status", on: h.on, title: h.from ? `${h.from} to ${h.to}` : h.to, from: h.from, status: h.to });
  }
  for (const c of j.changes) dated.push({ kind: c.fact, on: c.on, title: describe(c) });

  const upcoming: JobEvent[] = [];
  if (j.follow_up_on) {
    const days = daysBetween(today, j.follow_up_on);
    upcoming.push({ kind: "due", on: j.follow_up_on, title: "Follow-up due", detail: days > 0 ? `in ${many(days, "day")}` : days === 0 ? "today" : `${many(-days, "day")} late` });
  }
  return { upcoming, dated: newestFirst(dated), undated };
}

const newestFirst = (events: JobEvent[]) => events.reverse().sort((a, b) => b.on!.localeCompare(a.on!));

export type Entry = JobEvent & { job: Job; on: string };

/** Dated entries of every job up to today. Postings are left out: they are the employer's doing, and "Applied" gives the gap.
 * "Added" is left out for a job that was applied to on the same day. */
export function recentActivity(jobs: Job[], today: string): Entry[] {
  return jobs
    .flatMap((job) => jobEvents(job, today).dated.map((e) => ({ ...e, job, on: e.on! })))
    .filter((e) => e.kind !== "posted" && !(e.kind === "added" && e.on === e.job.applied_on) && e.on <= today)
    .sort((a, b) => b.on.localeCompare(a.on));
}
