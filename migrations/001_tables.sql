-- Tables. No description, comment, contact, email, sponsorship or visa data belongs here.

create table applications (
  id             uuid primary key,              -- Plane work item id
  identifier     text not null unique,          -- for example JOB-123
  company        text not null,
  role           text,
  location       text,
  status         text not null check (status in (
                   'Found', 'Needs Jack', 'Approved', 'Submitted', 'Assessment', 'Interviewing',
                   'Offer', 'Rejected', 'Withdrawn', 'Skipped', 'Other')),
  tracks         text[] not null default '{}',  -- empty means Unlabeled
  site           text not null check (site in (
                   'Greenhouse', 'Ashby', 'Lever', 'SmartRecruiters', 'Workday', 'LinkedIn', 'iCIMS', 'Other')),
  outreach       text not null check (outreach in ('none', 'sent', 'replied')),
  applied_on     date,                          -- null means date unknown, never guessed
  is_backfilled  boolean not null default false,
  is_reference   boolean not null default false, -- was a job, later marked Reference: kept but not counted
  in_plane       boolean not null default true,  -- false when a complete sync no longer lists it
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create table sync_runs (
  id              bigint generated always as identity primary key,
  started_at      timestamptz not null default now(),
  finished_at     timestamptz,
  status          text not null default 'running' check (status in ('running', 'ok', 'failed')),
  items_seen      integer,
  items_reference integer,
  status_changes  integer,
  error_code      text                           -- a short code, never a message or response body
);

-- At most one sync at a time.
create unique index sync_runs_one_running on sync_runs (status) where status = 'running';
create index sync_runs_last_ok on sync_runs (finished_at desc) where status = 'ok';

create table status_changes (
  id              bigint generated always as identity primary key,
  application_id  uuid not null references applications (id),
  from_status     text,
  to_status       text not null,
  changed_on      date not null,
  source          text not null check (source in ('sync', 'backfill')),
  sync_run_id     bigint references sync_runs (id),
  recorded_at     timestamptz not null default now()
);

create index status_changes_application on status_changes (application_id);
-- Loading the same CSV twice adds nothing. Synced changes may legitimately repeat within a day.
create unique index status_changes_backfill_once
  on status_changes (application_id, to_status, changed_on) where source = 'backfill';

create function forbid_change() returns trigger language plpgsql as $$
begin
  raise exception '% is append only', tg_table_name;
end $$;

create trigger status_changes_append_only
  before update or delete on status_changes
  for each row execute function forbid_change();
