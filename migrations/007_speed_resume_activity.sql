-- Posting date, exact apply time, resume and referral, with a record of when they change.
-- Every new column is optional or has a default, so code written before this file keeps working.

alter table applications
  add column posted_on   date,         -- the Chicago day of the posting; null means unknown, never guessed
  add column posted_at   timestamptz,  -- only when the posting time is known
  add column applied_at  timestamptz,  -- only when the time is known; it always falls on applied_on
  add column resume      text check (resume in ('tailored', 'master')),  -- null means not recorded
  add column referral    boolean not null default false,
  add column added_on    date,         -- the day a sync first saw a job that is newer than this record
  add column facts_since date;         -- outreach, referral and resume are compared from this day; null means not yet

create table fact_changes (
  id              bigint generated always as identity primary key,
  application_id  uuid not null references applications (id),
  fact            text not null check (fact in ('outreach', 'referral', 'resume')),
  from_value      text,
  to_value        text,                          -- null when the label was removed
  changed_on      date not null,                 -- the day a sync first saw it
  sync_run_id     bigint references sync_runs (id),
  recorded_at     timestamptz not null default now()
);
create index fact_changes_application on fact_changes (application_id);
create trigger fact_changes_append_only
  before update or delete on fact_changes
  for each row execute function forbid_change();

-- How soon after the posting the application went out. The only definition of the buckets.
-- With both times it uses real hours. With a date on either side it uses calendar days in Chicago.
create function application_speed(posted_on date, posted_at timestamptz, applied_on date, applied_at timestamptz)
returns text language sql immutable as $$
  select case
    when posted_on is null or applied_on is null or applied_on < posted_on or applied_at < posted_at then 'unknown'
    when posted_at is not null and applied_at is not null then
      case when applied_at - posted_at <= interval '24 hours'  then 'within_24h'
           when applied_at - posted_at <= interval '48 hours'  then 'within_48h'
           when applied_at - posted_at <= interval '168 hours' then 'within_7d'
           else 'over_7d' end
    when applied_on = posted_on      then 'within_24h'
    when applied_on - posted_on = 1  then 'within_48h'
    when applied_on - posted_on <= 7 then 'within_7d'
    else 'over_7d' end
$$;

-- "create or replace view" may only add columns at the end, which also keeps older readers working.
create or replace view application_facts as
with reached as (
  select id as application_id, status from applications
  union
  select application_id, to_status from status_changes
  union
  select application_id, from_status from status_changes where from_status is not null
), flags as (
  select application_id,
         bool_or(is_applied_status(status))  as applied,
         bool_or(is_reply_status(status))    as replied,
         bool_or(is_positive_status(status)) as positive_reply,
         bool_or(status = 'Offer')           as offer
  from reached
  group by application_id
)
select a.id, a.identifier, a.company, a.role, a.location, a.status,
       case when cardinality(a.tracks) = 0 then array['Unlabeled'] else a.tracks end as tracks,
       a.site, a.outreach, a.outreach <> 'none' as has_outreach,
       a.applied_on, a.is_backfilled, a.in_plane,
       f.applied, f.replied, f.positive_reply, f.offer,
       a.status = 'Interviewing' as interviewing,
       a.posted_on, a.posted_at, a.applied_at, a.added_on,
       coalesce(a.resume, 'not_recorded') as resume,
       a.referral,
       -- Each job is in one group, and a referral wins over outreach.
       case when a.referral then 'referral' when a.outreach <> 'none' then 'outreach' else 'none' end as contact,
       s.speed,                                                     -- null for a job that was never applied to
       case when s.speed <> 'unknown' then a.applied_on - a.posted_on end as days_to_apply,
       case when s.speed <> 'unknown'
            then extract(epoch from a.applied_at - a.posted_at) / 3600 end as hours_to_apply
from applications a
join flags f on f.application_id = a.id
cross join lateral (
  select case when f.applied then application_speed(a.posted_on, a.posted_at, a.applied_on, a.applied_at) end as speed
) s
where not a.is_reference;

create or replace view application_board as
select f.id, f.identifier, f.company, f.role, f.location, f.status, f.tracks, f.site, f.outreach, f.has_outreach,
       f.applied_on, f.is_backfilled, f.in_plane, f.applied, f.replied, f.positive_reply, f.offer, f.interviewing,
       case when not f.applied then null
            when f.status in ('Rejected', 'Withdrawn', 'Skipped') then 'closed'
            when f.replied then 'replied'
            else 'open' end as phase,
       case when f.status = 'Submitted' and not f.replied and f.in_plane
            then f.applied_on + 14 end as follow_up_on,
       case when is_reply_status((select c.from_status from status_changes c where c.application_id = f.id
                                  order by c.changed_on, c.id limit 1)) then null
            else (select min(c.changed_on) from status_changes c
                  where c.application_id = f.id and is_reply_status(c.to_status)) end as first_reply_on,
       f.posted_on, f.posted_at, f.applied_at, f.added_on, f.resume, f.referral, f.contact,
       f.speed, f.days_to_apply, f.hours_to_apply
from application_facts f;

create view metric_by_speed as
select speed, count(*) as applied,
       count(*) filter (where replied) as replied,
       count(*) filter (where positive_reply) as positive_replies,
       metric_rate(count(*) filter (where replied), count(*)) as reply_rate,
       metric_rate(count(*) filter (where positive_reply), count(*)) as positive_reply_rate
from application_facts where applied group by speed;

create view metric_by_resume as
select resume, count(*) as applied,
       count(*) filter (where replied) as replied,
       count(*) filter (where positive_reply) as positive_replies,
       metric_rate(count(*) filter (where replied), count(*)) as reply_rate,
       metric_rate(count(*) filter (where positive_reply), count(*)) as positive_reply_rate
from application_facts where applied group by resume;

-- Three groups now: referral, outreach, none. No page ever read this view, only tests.
drop view metric_by_outreach;
create view metric_by_outreach as
select contact, count(*) as applied,
       count(*) filter (where replied) as replied,
       count(*) filter (where positive_reply) as positive_replies,
       metric_rate(count(*) filter (where replied), count(*)) as reply_rate,
       metric_rate(count(*) filter (where positive_reply), count(*)) as positive_reply_rate
from application_facts where applied group by contact;

-- The median uses calendar days, the one unit every job with a known speed has. Like a rate, it needs 10 jobs.
create view metric_speed_totals as
select count(*) filter (where speed <> 'unknown')                              as known,
       count(*) filter (where posted_on is null)                               as no_posted_date,
       count(*) filter (where posted_on is not null and speed = 'unknown')     as no_applied_date,
       count(*) filter (where speed in ('within_24h', 'within_48h'))           as within_48h,
       count(*) filter (where speed in ('within_24h', 'within_48h') and replied) as within_48h_replied,
       metric_rate(count(*) filter (where speed in ('within_24h', 'within_48h') and replied),
                   count(*) filter (where speed in ('within_24h', 'within_48h'))) as within_48h_reply_rate,
       case when count(days_to_apply) >= 10
            then percentile_cont(0.5) within group (order by days_to_apply) end as median_days
from application_facts where applied;
