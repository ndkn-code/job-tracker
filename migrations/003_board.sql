-- One row per job for the dashboard, built on application_facts so the definitions stay in one place.
create view application_board as
select f.*,
       case when not f.applied then null
            when f.status in ('Rejected', 'Withdrawn', 'Skipped') then 'closed'
            when f.replied then 'replied'
            else 'open' end as phase,
       -- Set only while a follow-up can still come due.
       case when f.status = 'Submitted' and not f.replied and f.in_plane
            then f.applied_on + 14 end as follow_up_on,
       (select min(c.changed_on) from status_changes c
        where c.application_id = f.id and is_reply_status(c.to_status)) as first_reply_on
from application_facts f;

-- Every applied job is in exactly one of these.
create view metric_by_tab as
select case when phase = 'open' and follow_up_on <= app_today() then 'follow_up'
            when phase = 'open' then 'waiting'
            else phase end as tab,
       count(*) as jobs
from application_board where applied group by 1;
