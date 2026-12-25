-- Metric definitions. This file is the only place they are defined.

-- "Today" for Jack, not for the server.
create function app_today() returns date language sql stable as
$$ select (now() at time zone 'America/Chicago')::date $$;

create function is_applied_status(s text) returns boolean language sql immutable as
$$ select s in ('Submitted', 'Assessment', 'Interviewing', 'Offer', 'Rejected') $$;

create function is_reply_status(s text) returns boolean language sql immutable as
$$ select s in ('Assessment', 'Interviewing', 'Offer', 'Rejected') $$;

create function is_positive_status(s text) returns boolean language sql immutable as
$$ select s in ('Assessment', 'Interviewing', 'Offer') $$;

-- Percent with one decimal, or null when the group has fewer than 10 applications.
create function metric_rate(part bigint, whole bigint) returns numeric language sql immutable as
$$ select case when whole >= 10 then round(100.0 * part / whole, 1) end $$;

-- One row per job. Each flag is "ever reached", from the current status plus all history.
create view application_facts as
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
       a.status = 'Interviewing' as interviewing
from applications a
join flags f on f.application_id = a.id
where not a.is_reference;

create view metric_totals as
select count(*)                                                 as jobs,
       count(*) filter (where applied)                          as applied,
       count(*) filter (where replied)                          as replied,
       count(*) filter (where positive_reply)                   as positive_replies,
       count(*) filter (where interviewing)                     as interviewing,
       count(*) filter (where offer)                            as offers,
       count(*) filter (where applied and applied_on is null)   as applied_date_unknown,
       count(*) filter (where not in_plane)                     as no_longer_in_plane
from application_facts;

create view metric_by_status as
select status, count(*) as jobs from application_facts group by status;

create view metric_applied_by_day as
select applied_on as day, count(*) as applied
from application_facts where applied and applied_on is not null group by 1;

-- Weeks start on Monday.
create view metric_applied_by_week as
select date_trunc('week', applied_on::timestamp)::date as week_start, count(*) as applied
from application_facts where applied and applied_on is not null group by 1;

create view metric_funnel as
select s.position, s.stage, s.jobs, t.applied, metric_rate(s.jobs, t.applied) as pct_of_applied
from metric_totals t
cross join lateral (values
  (1, 'Applied', t.applied), (2, 'Replied', t.replied),
  (3, 'Positive reply', t.positive_replies), (4, 'Offer', t.offers)
) as s (position, stage, jobs);

-- A job with two tracks counts once under each, so these rows can add up to more than the total.
create view metric_by_track as
select track, count(*) as applied,
       count(*) filter (where replied) as replied,
       count(*) filter (where positive_reply) as positive_replies,
       metric_rate(count(*) filter (where replied), count(*)) as reply_rate,
       metric_rate(count(*) filter (where positive_reply), count(*)) as positive_reply_rate
from application_facts cross join lateral unnest(tracks) as track
where applied group by track;

create view metric_by_site as
select site, count(*) as applied,
       count(*) filter (where replied) as replied,
       count(*) filter (where positive_reply) as positive_replies,
       metric_rate(count(*) filter (where replied), count(*)) as reply_rate,
       metric_rate(count(*) filter (where positive_reply), count(*)) as positive_reply_rate
from application_facts where applied group by site;

create view metric_by_outreach as
select has_outreach, count(*) as applied,
       count(*) filter (where replied) as replied,
       count(*) filter (where positive_reply) as positive_replies,
       metric_rate(count(*) filter (where replied), count(*)) as reply_rate,
       metric_rate(count(*) filter (where positive_reply), count(*)) as positive_reply_rate
from application_facts where applied group by has_outreach;

-- Read this with "order by days_waiting desc, identifier".
create view follow_up_list as
select identifier, company, role, applied_on, app_today() - applied_on as days_waiting,
       tracks, has_outreach, is_backfilled
from application_facts
where status = 'Submitted' and not replied and in_plane and app_today() - applied_on >= 14;

create view last_successful_sync as
select max(finished_at) as finished_at,
       coalesce(max(finished_at) < now() - interval '3 hours', true) as is_stale
from sync_runs where status = 'ok';
