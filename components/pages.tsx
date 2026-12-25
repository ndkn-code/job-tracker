"use client";

import { useMemo, useState } from "react";
import { addDays, ago, daysBetween } from "../lib/dates.ts";
import { FOLLOW_UP_DAYS, type Group, type GroupBy, MIN_GROUP, SPEED_NAMES, byWeek, funnel, groupBy, speedTotals } from "../lib/metrics.ts";
import { RecentActivity } from "./activity.tsx";
import { COLORS, percent, plural } from "./bits.tsx";
import { WeekChart, WeekLegend, WeekTable } from "./chart.tsx";
import { LastSync, Notices, PageTitle, useBoard } from "./shell.tsx";
import { JobTable } from "./table.tsx";

export function FollowUps() {
  const { jobs, today } = useBoard();
  const tabs = useMemo(() => {
    const open = jobs.filter((j) => j.follow_up_on).sort((a, b) => (a.applied_on! < b.applied_on! ? -1 : 1));
    const soon = addDays(today, 7);
    const due = open.filter((j) => j.follow_up_on! <= today);
    return [
      { id: "due", name: "Due now", jobs: due, empty: open.length > due.length ? `Nothing due yet. ${open.length - due.length} coming up.` : undefined },
      { id: "soon", name: "Next 7 days", jobs: open.filter((j) => j.follow_up_on! > today && j.follow_up_on! <= soon) },
      { id: "later", name: "Later", jobs: open.filter((j) => j.follow_up_on! > soon) },
    ];
  }, [jobs, today]);
  const unknown = jobs.filter((j) => j.status === "Submitted" && j.phase === "open" && j.in_plane && !j.applied_on).length;
  return (
    <>
      <PageTitle icon="clock" title="Follow-ups" exports={tabs.flatMap((t) => t.jobs)}>Submitted with no reply after {FOLLOW_UP_DAYS} days, oldest first.</PageTitle>
      <div className="body">
        <Notices />
        <JobTable title="Follow-ups" tabs={tabs} empty="No follow-ups here" />
        {unknown > 0 && <p className="muted">{plural(unknown, "submitted job")} with an unknown date cannot be listed.</p>}
      </div>
    </>
  );
}

const STAGE_COLORS = [COLORS.blue, COLORS.sky, COLORS.violet, COLORS.green];

function Funnel() {
  const { jobs } = useBoard();
  const [mode, setMode] = useState<"count" | "rate">("count");
  const stages = funnel(jobs);
  const applied = stages[0].jobs;
  return (
    <section className="card area-funnel">
      <div className="card-head">
        <h2>Funnel</h2>
        <div className="switch push" role="group" aria-label="Show">
          {(["count", "rate"] as const).map((m) => <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}>{m === "count" ? "Count" : "Rate"}</button>)}
        </div>
      </div>
      <ul className="funnel">
        {stages.map((s, i) => {
          const share = s.pct === null ? "too few to rate" : `${s.pct}%`;
          return (
            <li key={s.stage}>
              <span>{s.stage}</span>
              <span className="track">{s.jobs > 0 && <i style={{ width: `${(s.jobs / applied) * 100}%`, background: STAGE_COLORS[i] }} />}</span>
              <span className="v">{mode === "count" ? s.jobs : share}<small>{mode === "count" ? share : `${s.jobs} of ${applied}`}</small></span>
            </li>
          );
        })}
      </ul>
      <p className="foot">Each stage counts jobs that ever reached it, so an interview that ended in a rejection is still a positive reply.</p>
    </section>
  );
}

/** Jobs that cannot be placed in a group are counted, without a rate to compare. */
const UNPLACED = ["Unknown", "Not recorded"];

function Rates({ groups }: { groups: Group[] }) {
  return (
    <ul className="rates">
      {groups.map((g) => UNPLACED.includes(g.name) ? (
        <li key={g.name} className="muted"><div className="line"><span>{g.name}</span><small>{plural(g.applied, "job")}</small></div></li>
      ) : (
        <li key={g.name}>
          <div className="line"><span>{g.name}</span><span><small>{g.replied} of {g.applied} replied</small>&nbsp; <span className="num">{percent(g.rate)}</span></span></div>
          <div className="track" aria-hidden="true">{g.rate !== null && <i style={{ width: `${g.rate}%` }} />}</div>
        </li>
      ))}
      {!groups.length && <li className="muted">No applications yet.</li>}
    </ul>
  );
}

function SpeedCard() {
  const { jobs } = useBoard();
  const t = speedTotals(jobs);
  const found = groupBy(jobs, "speed");
  const buckets = Object.values(SPEED_NAMES).filter((name) => name !== SPEED_NAMES.unknown)
    .map((name) => found.find((g) => g.name === name) ?? { name, applied: 0, replied: 0, positive: 0, rate: null });
  return (
    <section className="card area-speed">
      <div className="card-head"><h2>Speed after posting</h2></div>
      <div className="figures">
        <p><span>Within 48 hours</span><b>{t.within48}<small> of {t.known} with known dates</small></b>
          <span>{t.within48Replied} replied{t.within48Rate !== null && ` · ${t.within48Rate}%`}</span></p>
        <p><span>Median time to apply</span><b>{t.medianDays === null ? "Too few" : plural(t.medianDays, "day")}</b>
          <span>{t.medianDays === null ? `Needs ${MIN_GROUP} known dates` : "in calendar days"}</span></p>
      </div>
      <Rates groups={buckets} />
      <p className="foot">
        <b>{t.noPostingDate} with no posting date</b>{t.noAppliedDate > 0 && ` · ${t.noAppliedDate} with no applied date`}. Uses real hours when both times are known.
        Otherwise it uses Chicago calendar days: the same day is within 24 hours and the next day is 24 to 48.
      </p>
    </section>
  );
}

const COMPARE: [GroupBy, string][] = [["track", "Track"], ["resume", "Resume"], ["outreach", "Referral and outreach"], ["site", "Job site"]];

function Compare() {
  const { jobs } = useBoard();
  return (
    <section className="card area-groups">
      <div className="card-head"><h2>Reply rate by group</h2></div>
      <div className="compare">
        {COMPARE.map(([by, name]) => <div key={by}><h3>{name}</h3><Rates groups={groupBy(jobs, by)} /></div>)}
      </div>
      <p className="foot">
        These are small numbers, so a gap between groups does not show what caused it. Groups under {MIN_GROUP} show counts, not a rate.
        A job with two tracks counts in both. A referral counts as a referral even if outreach was sent too. A reply to outreach is not a reply to the application.
      </p>
    </section>
  );
}

export function Analytics() {
  const { jobs, today } = useBoard();
  const oldest = jobs.reduce((min, j) => (j.applied && j.applied_on && j.applied_on < min ? j.applied_on : min), today);
  const weeks = byWeek(jobs, today, Math.max(12, Math.min(26, Math.floor(daysBetween(oldest, today) / 7) + 2)));
  const undated = jobs.filter((j) => j.applied && !j.applied_on).length;
  return (
    <>
      <PageTitle icon="chart" title="Analytics">How applications turn into replies, <LastSync />.</PageTitle>
      <div className="body">
        <Notices />
        <div className="analytics">
          <Funnel />
          <section className="card area-weeks">
            <div className="card-head"><h2>Applications per week <span className="muted">· last {weeks.length}</span></h2><span className="push"><WeekLegend /></span></div>
            <div className="pad"><WeekChart weeks={weeks} height={150} label="Applications per week" /><WeekTable weeks={weeks} /></div>
            <p className="foot">The amber line marks how many of that week&apos;s applications got a reply. Weeks start on Monday.{undated > 0 && ` ${plural(undated, "job")} with an unknown date ${undated === 1 ? "is" : "are"} not shown.`}</p>
          </section>
          <SpeedCard />
          <Compare />
          <RecentActivity />
        </div>
      </div>
    </>
  );
}

const CODES: Record<string, string> = {
  config: "Plane key missing", plane_auth: "Plane refused the key", plane_rate_limited: "Plane rate limit", plane_http: "Plane error",
  plane_network: "Could not reach Plane", plane_timeout: "Plane was too slow", plane_shape: "Unexpected answer from Plane",
  plane_incomplete: "Plane sent an incomplete list", plane_empty: "Plane sent an empty list", database: "Database error", abandoned: "Cut off",
};

export function SyncStatus() {
  const { snapshot, now } = useBoard();
  const applied = snapshot.jobs.filter((j) => j.applied);
  const recorded: [string, number][] = [
    ["Applied date", applied.filter((j) => j.applied_on).length], ["Posting date", applied.filter((j) => j.posted_on).length],
    ["Both exact times", applied.filter((j) => j.posted_at && j.applied_at).length], ["Resume used", applied.filter((j) => j.resume !== "not_recorded").length],
  ];
  const when = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Chicago" });
  return (
    <>
      <PageTitle icon="sync" title="Sync status">Plane is read every hour, <LastSync />.</PageTitle>
      <div className="body">
        <Notices />
        <div className="sync">
        <section className="card" style={{ overflowX: "auto" }}>
          <div className="card-head"><h2>Recent syncs</h2><span className="count">{snapshot.runs.length}</span></div>
          {snapshot.runs.length ? (
            <table className="runs">
              <thead><tr><th>Started</th><th className="hide-phone">Items read</th><th className="hide-phone">Status changes</th><th>Result</th></tr></thead>
              <tbody>
                {snapshot.runs.map((r) => (
                  <tr key={r.started_at}>
                    <td>{when.format(Date.parse(r.started_at))} <span className="muted hide-phone">· {ago(Date.parse(r.started_at), now)}</span></td>
                    <td className="num hide-phone">{r.items_seen ?? "None"}</td><td className="num hide-phone">{r.status_changes ?? "None"}</td>
                    <td><span className={`pill ${r.status === "ok" ? "green" : "red"}`} style={{ paddingLeft: 11 }}>{r.status === "ok" ? "OK" : (CODES[r.error_code ?? ""] ?? "Failed")}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <div className="empty"><b>No syncs yet</b><span>Use Refresh now, or wait for the hourly sync.</span></div>}
        </section>
        <section className="card">
          <div className="card-head"><h2>What is recorded</h2></div>
          <ul className="rates">
            {recorded.map(([name, n]) => (
              <li key={name}>
                <div className="line"><span>{name}</span><small>{n} of {applied.length}</small></div>
                <div className="track" aria-hidden="true">{n > 0 && <i style={{ width: `${(n / applied.length) * 100}%` }} />}</div>
              </li>
            ))}
          </ul>
          <p className="foot">Applied jobs that have each fact in Plane. A missing one is shown as unknown and never guessed.</p>
        </section>
        </div>
        <p className="muted">Times are Chicago time. If the last good sync is over an hour old, opening this site starts one. A failed sync never changes existing rows.</p>
      </div>
    </>
  );
}
