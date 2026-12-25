import type { Job, Snapshot, SyncRun } from "../board.ts";
import { addDays, daysBetween, todayAt } from "../dates.ts";
import data from "./snapshot.json" with { type: "json" };

/** Invented data for DEMO_MODE, moved so that its last day is today. */
export function demoSnapshot(now = Date.now()): Snapshot {
  const shift = daysBetween(data.today, todayAt(now));
  const move = (day: string | null) => (day === null ? null : addDays(day, shift));
  const moveTime = (time: string | null) => (time === null ? null : new Date(Date.parse(time) + shift * 86_400_000).toISOString());
  const at = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  const runs = Array.from({ length: 12 }, (_, i): SyncRun => {
    const failed = i === 5;
    return {
      started_at: at(20 + i * 60), finished_at: at(19.9 + i * 60), status: failed ? "failed" : "ok",
      items_seen: failed ? null : data.jobs.length, status_changes: failed ? null : [2, 0, 1, 0, 0][i % 5],
      error_code: failed ? "plane_rate_limited" : null,
    };
  });
  return {
    jobs: (data.jobs as Job[]).map((j) => ({
      ...j,
      applied_on: move(j.applied_on),
      follow_up_on: move(j.follow_up_on),
      first_reply_on: move(j.first_reply_on),
      posted_on: move(j.posted_on),
      posted_at: moveTime(j.posted_at),
      applied_at: moveTime(j.applied_at),
      added_on: move(j.added_on),
      changes: j.changes.map((c) => ({ ...c, on: addDays(c.on, shift) })),
      history: j.history.map((h) => ({ ...h, on: addDays(h.on, shift) })),
    })),
    runs,
    last_ok_at: runs[0].finished_at,
  };
}
