# Job tracker

A private record of job applications: Plane is the source of truth, an hourly sync copies the useful
fields to Neon Postgres, and SQL views compute the metrics. This repo holds the backend only. There is no
dashboard, login or refresh button yet, and `POST /api/sync` is the only route.

    Plane  ->  POST /api/sync (hourly, GitHub Actions)  ->  Neon tables  ->  SQL views

## Commands

| Command | What it does |
| --- | --- |
| `npm test`, `npm run lint`, `npm run typecheck`, `npm run build` | Checks. Tests use an in-process Postgres and need no keys. |
| `npm run db:migrate` | Applies new files from `migrations/`. |
| `npm run db:history -- history.csv` | Loads past status changes. |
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
| `SYNC_SECRET` | Vercel and GitHub Actions secrets | Same value in both, at least 32 characters: `openssl rand -hex 32`. |
| `SYNC_URL` | GitHub Actions secrets | `https://<domain>/api/sync` |

`DEMO_MODE=1` blocks every database connection. `PLANE_API_BASE` is for local tests only.

## Sync

- Everything is read from Plane first: project, states, labels, then all pages of work items. A failed page,
  a missing field, or fewer items than Plane says exist stops the run before any row changes.
- Then all writes happen in one transaction. Running it again with the same data changes nothing.
- Only one sync runs at a time. A second caller gets `202`. A run left open for 10 minutes counts as failed.
- Rows are never deleted. An item missing from a complete read is kept, still counted, and marked
  `in_plane = false`, so archiving old rejections does not bend the rates. It leaves the follow-up list.
  To stop counting a job, label it `reference (not a job)` and let one sync run before deleting it in Plane.
- An unknown state is stored as `Other`.
- Rate limits: it waits for the reset time Plane sends, within a 90 second budget.
- Responses: `200` ok, `202` already running, `401` wrong secret, `502` failed with a short code. The code is
  also saved in `sync_runs.error_code`.
- A success revalidates the Next.js cache tag `dashboard`. Nothing uses that tag yet. It serves old data
  once and refreshes on the next request, so the future dashboard should be requested once after each sync.

GitHub turns off scheduled workflows in a public repo after 60 days without repo activity. If syncs stop,
turn the workflow back on in the Actions tab.

### Privacy

The description is read in memory for one thing, the hostname of the posting link, and then dropped. The
stored fields are the columns of `applications`, nothing else. Emails and sponsorship or visa wording are
removed from titles. A person's name typed into a title cannot be detected, so keep names out of titles.
Errors are short codes, never response bodies.

## Metrics

Defined once, in `migrations/002_views.sql`. "Ever reached" uses the current status plus all recorded history.
Reference items are left out everywhere.

| Metric | Definition | Denominator |
| --- | --- | --- |
| Applied | Ever reached Submitted, Assessment, Interviewing, Offer or Rejected. Withdrawn counts only if history shows one of those. | none |
| Replied | Ever reached Assessment, Interviewing, Offer or Rejected. An automatic confirmation email is not a reply. | Applied |
| Positive reply | Ever reached Assessment, Interviewing or Offer, even if rejected later. | Applied |
| Offer | Ever reached Offer. | Applied |
| Interviewing | Status is Interviewing now. | none |
| Per day, per week | Applied jobs by `applied_on`. Weeks start on Monday. Jobs without a date appear only in `applied_date_unknown`. | none |
| Rate by track, site, outreach | Replied, or positive replies, in the group. | Applied in the same group |
| Follow-up list | Submitted, never replied, still in Plane, applied 14 or more days ago. Jobs without a date cannot be listed. | none |

- A rate is null when its group has fewer than 10 applied jobs. Counts are always there.
- A job with two tracks counts once in totals and once under each track, so track rows can add up to more.
- Outreach means the label `outreach: sent` or `outreach: replied`. A reply to outreach is not a reply to the
  application.
- The job site is `Other` when there is no link or the host is not a known one.
- "Today" is the date in Chicago (`app_today()`).

Views: `metric_totals`, `metric_by_status`, `metric_applied_by_day`, `metric_applied_by_week`,
`metric_funnel`, `metric_by_track`, `metric_by_site`, `metric_by_outreach`, `follow_up_list`,
`last_successful_sync` (stale after 3 hours), and `application_facts` with one row per job.

## Past status changes

    identifier,status,changed_on
    JOB-12,Submitted,2026-01-15

Run a sync first, so the jobs exist. The whole file is refused if any line is invalid, and messages give line
numbers only. Loading a file twice adds nothing. `status_changes` is append only, so check dates before
loading. All `.csv` files are gitignored.
