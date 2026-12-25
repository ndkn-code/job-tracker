-- Two more job sites. Rows get their new value on the next sync.
alter table applications drop constraint applications_site_check;
alter table applications add constraint applications_site_check check (site in (
  'Greenhouse', 'Ashby', 'Lever', 'SmartRecruiters', 'Workday', 'LinkedIn', 'iCIMS', 'Workable', 'Rippling', 'Other'));
