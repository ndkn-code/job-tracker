import type { Db } from "./db.ts";
import type { Site, Status } from "./transform.ts";

export type HistoryEntry = { from: string | null; to: string; on: string };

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
  history: HistoryEntry[];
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
          coalesce((select json_agg(json_build_object('from', c.from_status, 'to', c.to_status, 'on', c.changed_on)
                                    order by c.changed_on, c.id)
                    from status_changes c where c.application_id = b.id), '[]') as history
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
