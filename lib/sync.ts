import type { Db } from "./db.ts";
import { type PlaneSnapshot, SyncError, type SyncErrorCode } from "./plane.ts";
import { toRecord } from "./transform.ts";

export type SyncResult =
  | { status: "ok"; seen: number; changes: number }
  | { status: "busy" }
  | { status: "failed"; code: SyncErrorCode };

const ITEMS = `
  select * from jsonb_to_recordset($1::text::jsonb) as i (
    id uuid, identifier text, company text, role text, location text, status text, tracks jsonb,
    site text, outreach text, applied_on date, posted_on date, posted_at timestamptz,
    applied_at timestamptz, resume text, referral boolean, is_backfilled boolean, is_reference boolean)`;

/** Claims the single running slot, or returns null when another sync holds it. */
async function claimRun(db: Db): Promise<string | null> {
  const [, rows] = await db.transaction([
    // A run this old was cut off: the route may run for at most two minutes.
    {
      text: `update sync_runs set status = 'failed', finished_at = now(), error_code = 'abandoned'
             where status = 'running' and started_at < now() - interval '10 minutes'`,
    },
    {
      text: `insert into sync_runs default values
             on conflict (status) where status = 'running' do nothing returning id::text as id`,
    },
  ]);
  return (rows[0]?.id as string | undefined) ?? null;
}

async function save(db: Db, runId: string, snapshot: PlaneSnapshot): Promise<number> {
  const items = JSON.stringify(snapshot.items.map((i) => toRecord(i, snapshot.projectIdentifier)));
  const results = await db.transaction([
    // Fails the whole transaction (division by zero) if this run lost its slot.
    { text: `select 1 / count(*) from sync_runs where id = $1::bigint and status = 'running'`, params: [runId] },
    {
      text: `with items as (${ITEMS})
        insert into status_changes (application_id, from_status, to_status, changed_on, source, sync_run_id)
        select a.id, a.status, i.status, app_today(), 'sync', $2::bigint
        from items i join applications a on a.id = i.id
        where not i.is_reference and a.status <> i.status`,
      params: [items, runId],
    },
    // Only for jobs whose facts were read before. What a job holds the first time is a baseline, not a change.
    {
      text: `with items as (${ITEMS})
        insert into fact_changes (application_id, fact, from_value, to_value, changed_on, sync_run_id)
        select a.id, c.fact, c.old, c.new, app_today(), $2::bigint
        from items i join applications a on a.id = i.id
        cross join lateral (values
          (1, 'referral', case when a.referral then 'yes' end, case when i.referral then 'yes' end),
          (2, 'resume', a.resume, i.resume),
          (3, 'outreach', nullif(a.outreach, 'none'), nullif(i.outreach, 'none'))
        ) as c (position, fact, old, new)
        where not i.is_reference and a.facts_since is not null and c.old is distinct from c.new
        order by a.id, c.position`,
      params: [items, runId],
    },
    // A job is "added" only if earlier runs already kept this record. The first run finds old jobs, not new ones.
    {
      text: `with items as (${ITEMS}),
        recording as (select exists (select 1 from applications where facts_since is not null) as begun)
        insert into applications as a (id, identifier, company, role, location, status, tracks, site,
                                       outreach, applied_on, is_backfilled, posted_on, posted_at, applied_at,
                                       resume, referral, facts_since, added_on)
        select id, identifier, company, role, location, status,
               array(select jsonb_array_elements_text(tracks)), site, outreach, applied_on, is_backfilled,
               posted_on, posted_at, applied_at, resume, referral, app_today(), case when begun then app_today() end
        from items cross join recording where not is_reference
        on conflict (id) do update set
          identifier = excluded.identifier, company = excluded.company, role = excluded.role,
          location = excluded.location, status = excluded.status, tracks = excluded.tracks,
          site = excluded.site, outreach = excluded.outreach, applied_on = excluded.applied_on,
          is_backfilled = excluded.is_backfilled, posted_on = excluded.posted_on, posted_at = excluded.posted_at,
          applied_at = excluded.applied_at, resume = excluded.resume, referral = excluded.referral,
          facts_since = coalesce(a.facts_since, excluded.facts_since), is_reference = false, in_plane = true, updated_at = now()
        where (a.identifier, a.company, a.role, a.location, a.status, a.tracks, a.site, a.outreach,
               a.applied_on, a.is_backfilled, a.posted_on, a.posted_at, a.applied_at, a.resume, a.referral,
               a.facts_since is null, a.is_reference, a.in_plane)
          is distinct from
              (excluded.identifier, excluded.company, excluded.role, excluded.location, excluded.status,
               excluded.tracks, excluded.site, excluded.outreach, excluded.applied_on,
               excluded.is_backfilled, excluded.posted_on, excluded.posted_at, excluded.applied_at,
               excluded.resume, excluded.referral, false, false, true)`,
      params: [items],
    },
    {
      text: `with items as (${ITEMS})
        update applications a set is_reference = true, updated_at = now()
        from items i where i.id = a.id and i.is_reference and not a.is_reference`,
      params: [items],
    },
    // Only reached after a complete read. Rows are flagged, never deleted.
    {
      text: `with items as (${ITEMS})
        update applications a set in_plane = false, updated_at = now()
        where a.in_plane and not exists (select 1 from items i where i.id = a.id)`,
      params: [items],
    },
    {
      text: `with items as (${ITEMS})
        update sync_runs r set status = 'ok', finished_at = now(),
          items_seen = (select count(*) from items),
          items_reference = (select count(*) from items where is_reference),
          status_changes = (select count(*) from status_changes c where c.sync_run_id = r.id)
        where r.id = $2::bigint
        returning r.status_changes`,
      params: [items, runId],
    },
  ]);
  return Number(results.at(-1)?.[0]?.status_changes ?? 0);
}

/** Whether a good sync finished in the last `minutes`. */
export async function syncedWithin(db: Db, minutes: number): Promise<boolean> {
  const [row] = await db.query("select coalesce(finished_at > now() - make_interval(mins => $1), false) as recent from last_successful_sync", [minutes]);
  return row.recent === true;
}

/** Reads all of Plane first, then writes everything in one transaction. */
export async function runSync(db: Db, read: () => Promise<PlaneSnapshot>): Promise<SyncResult> {
  let runId: string | null;
  try {
    runId = await claimRun(db);
  } catch {
    return { status: "failed", code: "database" };
  }
  if (runId === null) return { status: "busy" };

  try {
    const snapshot = await read();
    if (snapshot.items.length === 0) {
      const [row] = await db.query("select exists (select 1 from applications) as has_rows");
      if (row.has_rows) throw new SyncError("plane_empty");
    }
    return { status: "ok", seen: snapshot.items.length, changes: await save(db, runId, snapshot) };
  } catch (error) {
    // Database errors can quote row values, so only a code is kept.
    const code = error instanceof SyncError ? error.code : "database";
    await db
      .query(
        `update sync_runs set status = 'failed', finished_at = now(), error_code = $2
         where id = $1::bigint and status = 'running'`,
        [runId, code],
      )
      .catch(() => undefined);
    return { status: "failed", code };
  }
}
