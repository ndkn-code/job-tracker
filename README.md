# Job tracker

A private dashboard for job applications. Plane is the source of truth, an hourly sync copies the useful
fields to Neon Postgres, SQL views compute the metrics, and a password-protected page shows them.

    Plane  ->  POST /api/sync (hourly, GitHub Actions)  ->  Neon tables  ->  SQL views  ->  cached dashboard

## Try it without any keys

    npm install && npm run password        # prints AUTH_PASSWORD_HASH and SESSION_SECRET
    npm run build
    DEMO_MODE=1 AUTH_PASSWORD_HASH=... SESSION_SECRET=... npm start

`DEMO_MODE=1` shows invented applications and never connects to the database. It still asks for the password.
The data is in `lib/demo/snapshot.json`, built by `npm run demo:build`, and its dates move with the calendar.

## Commands

| Command | What it does |
| --- | --- |
| `npm test`, `npm run lint`, `npm run typecheck`, `npm run build` | Checks. Tests use an in-process Postgres and need no keys. |
| `npm run db:migrate` | Applies new files from `migrations/`. |
| `npm run db:history -- history.csv` | Loads past status changes. |
| `npm run password` | Asks for a password and prints the two login settings. |
| `npm run check:dev` | Runs the built app against a fake Plane server and the Neon dev branch. |

The database commands read `.env.local`. They ask the server for its branch id and stop unless it is the
dev branch. For production, make a separate gitignored file and pass the flag on purpose:

    node --env-file=.env.prod-db scripts/migrate.ts --production

Do not call that file `.env.production.local`, because Next.js would load it during local builds.

## Settings

Names are in `.env.example`.

| Name | Where | Notes |
| --- | --- | --- |
| `DATABASE_URL` | Vercel, `.env.local` | Pooled Neon connection string. |
| `DATABASE_URL_UNPOOLED`, `NEON_BRANCH`, `NEON_BRANCH_ID` | `.env.local` | Used by the scripts only. |
| `PLANE_API_KEY`, `PLANE_WORKSPACE_SLUG`, `PLANE_PROJECT_ID` | Vercel | Only GET requests are ever sent. |
| `AUTH_PASSWORD_HASH`, `SESSION_SECRET` | Vercel | From `npm run password`. Changing either one signs out every session. |
| `SYNC_SECRET` | Vercel and GitHub Actions secrets | Same value in both, at least 32 characters: `openssl rand -hex 32`. |
| `SYNC_URL` | GitHub Actions secrets | `https://<domain>/api/sync` |

`PLANE_API_BASE` is for local tests only.

## Sync

- Everything is read from Plane first: project, states, labels, then all pages of work items. A failed page,
  a missing field, or fewer items than Plane says exist stops the run before any row changes.
- Then all writes happen in one transaction. Running it again with the same data changes nothing.
- Only one sync runs at a time. A second caller gets `202`. A run left open for 10 minutes counts as failed.
- Rows are never deleted. An item missing from a complete read is kept, still counted, and marked
  `in_plane = false`, so archiving old rejections does not bend the rates. It leaves the follow-up list.
  To stop counting a job, label it `reference (not a job)` and let one sync run before deleting it in Plane.
- An unknown state is stored as `Other`.
- An item added or deleted while the pages are being read stops that run. The next one picks it up.
- Recreating the Plane project gives every item a new id, and syncs then fail with `database` because the old rows
  still hold the same job numbers. The old rows then need a migration to the new ids before the next sync.
- Rate limits: it waits for the reset time Plane sends, within a 90 second budget.
- Responses: `200` ok, `202` already running, `401` wrong secret, `502` failed with a short code. The code is
  also saved in `sync_runs.error_code`.
- The page reads its rows from the Next.js cache, not the database. A finished sync marks that cache as old, and
  the workflow then calls `POST /api/sync/warm` with the same secret to load the new rows. If that call fails,
  the next visit shows the old rows once and loads the new ones behind it.
- "Refresh now" runs the same sync on the server for the signed-in user. The secret never reaches the browser.
- GitHub skips some hourly runs. When you open the site or come back to its tab and the last good sync is over 60
  minutes old, the page starts one sync in the background through the same path. It shows a message only if that fails,
  and a browser does not try again by itself for an hour. The single running slot covers this sync too.

### What to write in Plane

Each fact is optional. A missing or unreadable one is shown as unknown and counted, never guessed.

| Fact | In Plane |
| --- | --- |
| Applied date | The start date. |
| Posting date | A line or paragraph of its own in the description: `Posted: 2026-12-23` or `Posted: 2026-12-23T14:05:00Z`. |
| Exact time applied | The same way: `Applied: 2026-12-23T16:30:00-06:00`. It needs a zone and must fall on the start date in Chicago. |
| Resume | Label `resume: tailored` or `resume: master` (shown as "Generic"). Neither or both means not recorded. |
| Referral | Label `referral`. |
| Outreach | Label `outreach: sent` or `outreach: replied`. |

A posting date in the future or after the applied date counts as unknown, and so do two `Posted:` lines that disagree.

### Activity

`status_changes` and `fact_changes` (outreach, referral, resume) are append only and dated the day a sync first saw the
change. What a job holds the first time these facts are read is a baseline: the job panel lists it without a date and no
change is recorded. A job that first appears after that is "Added". Plane comments are never read.

GitHub turns off scheduled workflows in a public repo after 60 days without repo activity. If syncs stop,
turn the workflow back on in the Actions tab.

### Login

One password, kept as a scrypt hash. A signed, httpOnly cookie lasts 30 days. Five attempts per address and 60
in total are allowed every 15 minutes, counted in `login_attempts` under a keyed hash, so no address is stored.
If the database is down the count is kept in memory instead. Every page, action and route checks access itself.

### Privacy

The description is read in memory for three things, the hostname of the posting link and the `Posted:` and `Applied:`
dates, and then dropped. The
stored fields are the columns of `applications`, nothing else. Emails and sponsorship or visa wording are
removed from titles. A person's name typed into a title cannot be detected, nor can unusual visa wording, so keep both
out of titles.
Errors are short codes, never response bodies.

## Metrics

Defined once, in `migrations/002_views.sql` and `migrations/007_speed_resume_activity.sql`. "Ever reached" uses the current status plus all recorded history.
Reference items are left out everywhere.

| Metric | Definition | Denominator |
| --- | --- | --- |
| Applied | Ever reached Submitted, Assessment, Interviewing, Offer or Rejected. Withdrawn counts only if history shows one of those. | none |
| Replied | Ever reached Assessment, Interviewing, Offer or Rejected. An automatic confirmation email is not a reply. | Applied |
| Positive reply | Ever reached Assessment, Interviewing or Offer, even if rejected later. | Applied |
| Offer | Ever reached Offer. | Applied |
| Interviewing | Status is Interviewing now. | none |
| Per day, per week | Applied jobs by `applied_on`. Weeks start on Monday. Jobs without a date appear only in `applied_date_unknown`. | none |
| Rate by speed, resume, track, site, referral and outreach | Replied, or positive replies, in the group. | Applied in the same group |
| Follow-up list | Submitted, never replied, still in Plane, applied 14 or more days ago. Jobs without a date cannot be listed. | none |

- A rate is null when its group has fewer than 10 applied jobs. Counts are always there.
- A job with two tracks counts once in totals and once under each track, so track rows can add up to more.
- Outreach means the label `outreach: sent` or `outreach: replied`. A reply to outreach is not a reply to the
  application.
- Referral, Outreach sent and None are three separate groups. A job with both a referral and outreach is a Referral.
- These are small numbers. A gap between two groups does not show what caused it.
- The job site is `Other` when there is no link or the host is not a known one.
  A `gh_jid` in a link to a company's own site means Greenhouse.
- "Today" is the date in Chicago (`app_today()`).

### Speed

How long after the posting the application went out, decided by `application_speed()` in SQL.

| Bucket | Both times known | A date on either side |
| --- | --- | --- |
| Within 24 hours | 24 hours or less | Same calendar day |
| 24 to 48 hours | 48 hours or less | Next day |
| 2 to 7 days | 168 hours or less | 2 to 7 days later |
| Over 7 days | More | More |
| Unknown | No posting date or no applied date | Same |

Calendar days are Chicago days, so "next day" can be less than 24 real hours. "Within 48 hours" is the first two buckets
together. The median time to apply uses calendar days for every job, the one unit they all have, and needs 10 jobs.

### Tabs in the table

Every applied job is in exactly one tab besides All (`metric_by_tab`). They describe where a job stands now, so
Replied is smaller than the reply count: a job that was answered with a rejection is under Closed.

| Tab | Jobs |
| --- | --- |
| Follow up | The follow-up list above. |
| Waiting | Other applied jobs with no reply, including those without a date. |
| Replied | Ever had a reply and not closed: in practice Assessment, Interviewing and Offer. |
| Closed | Status is Rejected, Withdrawn or Skipped now. |

The browser sums the per-job flags from `application_board`, so filters are instant. `test/board.test.ts` checks
that those sums equal the SQL views. "Days to first reply" uses the first recorded reply date, which for synced
changes is the day the sync saw it. The amber line in the weekly charts counts jobs sent that week that were
answered at any time, while the calendar shows replies on the day they came.

Views: `application_board` (one row per job for the page), `metric_by_tab`, `metric_totals`, `metric_by_status`, `metric_applied_by_day`, `metric_applied_by_week`,
`metric_funnel`, `metric_by_track`, `metric_by_site`, `metric_by_outreach`, `metric_by_speed`, `metric_by_resume`, `metric_speed_totals`, `follow_up_list`,
`last_successful_sync` (stale after 3 hours), and `application_facts` with one row per job.

## Past status changes

    identifier,status,changed_on
    JOB-12,Submitted,2026-01-15

Run a sync first, so the jobs exist. The whole file is refused if any line is invalid, and messages give line
numbers only. Loading a file twice adds nothing. `status_changes` is append only, so check dates before
loading. All `.csv` files are gitignored.

## Design

Geist is self-hosted from `app/fonts` under the SIL Open Font License. Company tiles are monograms, because
fetching logos would tell another service where the applications went.
