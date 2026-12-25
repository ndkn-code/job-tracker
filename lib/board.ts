import type { Db } from "./db.ts";
import type { Site, Status } from "./transform.ts";

export type HistoryEntry = { from: string | null; to: string; on: string };

export type FactChange = { fact: "outreach" | "referral" | "resume"; from: string | null; to: string | null; on: string };
export type Speed = "within_24h" | "within_48h" | "within_7d" | "over_7d" | "unknown";

export type Job = {
  identifier: string;
  company: string;
  role: string | null;
  location: string | null;
  status: Status;
  tracks: string[];
  site: Site;
  outreach: "none" | "sent" | "replied";
  has_outreach: boolean;
  applied_on: string | null;
  is_backfilled: boolean;
  in_plane: boolean;
  applied: boolean;
  replied: boolean;
  positive_reply: boolean;
  offer: boolean;
  interviewing: boolean;
  phase: "open" | "replied" | "closed" | null;
  follow_up_on: string | null;
  first_reply_on: string | null;
  posted_on: string | null;
  posted_at: string | null;
  applied_at: string | null;
  /** Set only for jobs that appeared after changes began to be recorded. */
  added_on: string | null;
  resume: "tailored" | "master" | "not_recorded";
  referral: boolean;
  contact: "referral" | "outreach" | "none";
  /** Null for a job that was never applied to. */
  speed: Speed | null;
  days_to_apply: number | null;
  /** Only when both times are known. */
  hours_to_apply: number | null;
  history: HistoryEntry[];
  changes: FactChange[];
};

export type SyncRun = {
  started_at: string;
  finished_at: string | null;
  status: "running" | "ok" | "failed";
  items_seen: number | null;
  status_changes: number | null;
  error_code: string | null;
};

export type Snapshot = { jobs: Job[]; runs: SyncRun[]; last_ok_at: string | null };

const iso = (column: string) => `to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;

export async function readBoard(db: Db): Promise<Snapshot> {
  const [jobs, runs, last] = await db.transaction([
    {
      text: `select b.identifier, b.company, b.role, b.location, b.status, b.tracks, b.site, b.outreach,
          b.has_outreach, b.applied_on::text as applied_on, b.is_backfilled, b.in_plane, b.applied, b.replied,
          b.positive_reply, b.offer, b.interviewing, b.phase, b.follow_up_on::text as follow_up_on,
          b.first_reply_on::text as first_reply_on,
          b.posted_on::text as posted_on, ${iso("b.posted_at")} as posted_at, ${iso("b.applied_at")} as applied_at,
          b.added_on::text as added_on, b.resume, b.referral, b.contact, b.speed, b.days_to_apply,
          b.hours_to_apply::float as hours_to_apply,
          coalesce((select json_agg(json_build_object('from', c.from_status, 'to', c.to_status, 'on', c.changed_on)
                                    order by c.changed_on, c.id)
                    from status_changes c where c.application_id = b.id), '[]') as history,
          coalesce((select json_agg(json_build_object('fact', c.fact, 'from', c.from_value, 'to', c.to_value, 'on', c.changed_on)
                                    order by c.changed_on, c.id)
                    from fact_changes c where c.application_id = b.id), '[]') as changes
        from application_board b
        order by b.applied_on desc nulls last, b.identifier`,
    },
    {
      text: `select ${iso("started_at")} as started_at, ${iso("finished_at")} as finished_at, status, items_seen,
               status_changes, error_code
        from sync_runs where status <> 'running' order by id desc limit 20`,
    },
    { text: `select ${iso("finished_at")} as at from last_successful_sync` },
  ]);
  return {
    jobs: jobs as unknown as Job[],
    runs: runs as unknown as SyncRun[],
    last_ok_at: (last[0]?.at as string | null) ?? null,
  };
}
