"use client";

import { useMemo, useState } from "react";
import { addDays, ago, daysBetween } from "../lib/dates.ts";
import { FOLLOW_UP_DAYS, type GroupBy, MIN_GROUP, byWeek, funnel, groupBy } from "../lib/metrics.ts";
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
    <section className="card">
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

function Rates({ by, title, note }: { by: GroupBy; title: string; note?: string }) {
  const { jobs } = useBoard();
  const groups = groupBy(jobs, by);
  return (
    <section className="card">
      <div className="card-head"><h2>{title}</h2></div>
      <ul className="rates">
        {groups.map((g) => (
          <li key={g.name}>
            <div className="line"><span>{g.name}</span><span><small>{g.replied} of {g.applied} replied</small>&nbsp; <span className="num">{percent(g.rate)}</span></span></div>
            <div className="track" aria-hidden="true">{g.rate !== null && <i style={{ width: `${g.rate}%` }} />}</div>
          </li>
        ))}
        {!groups.length && <li className="muted">No applications yet.</li>}
      </ul>
      {note && <p className="foot">{note}</p>}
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
        <div className="halves">
          <Funnel />
          <section className="card">
            <div className="card-head"><h2>Applications per week <span className="muted">· last {weeks.length}</span></h2><span className="push"><WeekLegend /></span></div>
            <div className="pad"><WeekChart weeks={weeks} height={150} label="Applications per week" /><WeekTable weeks={weeks} /></div>
            <p className="foot">The amber line marks how many of that week&apos;s applications got a reply. Weeks start on Monday.{undated > 0 && ` ${plural(undated, "job")} with an unknown date ${undated === 1 ? "is" : "are"} not shown.`}</p>
          </section>
        </div>
        <div className="thirds">
          <Rates by="track" title="Reply rate by track" note="A job with two tracks counts in both." />
          <Rates by="site" title="Reply rate by job site" note={`Groups under ${MIN_GROUP} applications show counts, not a rate.`} />
          <Rates by="outreach" title="Reply rate by outreach" note="A reply to outreach is not counted as a reply to the application." />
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
  const when = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Chicago" });
  return (
    <>
      <PageTitle icon="sync" title="Sync status">Plane is read every hour, <LastSync />.</PageTitle>
      <div className="body">
        <Notices />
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
        <p className="muted">Times are Chicago time. A failed sync never changes existing rows.</p>
      </div>
    </>
  );
}
