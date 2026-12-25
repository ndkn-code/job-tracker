-- A job that already had a reply when recording began has no known first reply date, so a later rejection
-- must not be shown as its first reply.
create or replace view application_board as
select f.*,
       case when not f.applied then null
            when f.status in ('Rejected', 'Withdrawn', 'Skipped') then 'closed'
            when f.replied then 'replied'
            else 'open' end as phase,
       -- Set only while a follow-up can still come due.
       case when f.status = 'Submitted' and not f.replied and f.in_plane
            then f.applied_on + 14 end as follow_up_on,
       case when is_reply_status((select c.from_status from status_changes c where c.application_id = f.id
                                  order by c.changed_on, c.id limit 1)) then null
            else (select min(c.changed_on) from status_changes c
                  where c.application_id = f.id and is_reply_status(c.to_status)) end as first_reply_on
from application_facts f;
