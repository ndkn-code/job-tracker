"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { Job } from "../lib/board.ts";
import { type GroupBy, type Tab, groupBy, rate, speedTotals, tabOf, totals } from "../lib/metrics.ts";
import { COLORS, SERIES, TAB_NAMES, Tile, percent, plural } from "./bits.tsx";
import { Calendar } from "./calendar.tsx";
import { Icon, type IconName } from "./icons.tsx";
import { LastSync, Notices, PageTitle, useBoard } from "./shell.tsx";
import { JobTable } from "./table.tsx";

function Stat({ icon, color, title, value, children }: { icon: IconName; color: string; title: string; value: string | number; children: React.ReactNode }) {
  return (
    <section className="card stat">
      <h2><i style={{ background: color }}><Icon name={icon} size={13} width={1.7} /></i>{title}</h2>
      <b>{value}</b>
      <p>{children}</p>
    </section>
  );
}

const BY: [GroupBy, string, string][] = [["site", "Site", "job site"], ["track", "Track", "track"], ["outreach", "Outreach", "outreach"]];

function Breakdown() {
  const { jobs } = useBoard();
  const [by, setBy] = useState<GroupBy>("site");
  const groups = useMemo(() => groupBy(jobs, by), [jobs, by]);
  const applied = jobs.filter((j) => j.applied).length;
  const speed = useMemo(() => speedTotals(jobs), [jobs]);
  const top = groups.slice(0, 5);
  const rest = groups.slice(5);
  const others = rest.reduce((n, g) => n + g.applied, 0);
  return (
    <section className="card">
      <div className="card-head">
        <h2>Applications by {BY.find(([k]) => k === by)![2]}</h2>
        <div className="switch push" role="group" aria-label="Group applications by">
          {BY.map(([k, name]) => <button key={k} type="button" aria-pressed={by === k} onClick={() => setBy(k)}>{name}</button>)}
        </div>
      </div>
      <div className="breakdown">
        <div className="lead">
          <b>{applied}</b><span className="muted">/ applied</span>
          <span className="aside">
            {by === "track" ? <span className="muted">Jobs with two tracks count in both</span>
              : rest.length > 0 && <><i className="key" style={{ background: "var(--ghost)" }} />{plural(rest.length, "other")} · {others}</>}
          </span>
        </div>
        <div className="seg" aria-hidden="true">
          {top.map((g, i) => <i key={i} style={{ flex: `${g.applied} 1 0`, background: SERIES[i] }} />)}
          {others > 0 && <i className="hatch" style={{ flex: `${others} 1 0` }} />}
          {!applied && <i className="hatch" style={{ flex: 1 }} />}
        </div>
        <ul className="rows">
          {top.map((g, i) => (
            <li key={g.name}>
              <span className="stripe" style={{ background: SERIES[i] }} /><Tile name={g.name} size="sm" />
              <span className="name">{g.name}</span><small>{g.replied} replied</small>
              <span className="pct" title={g.rate === null ? "Fewer than 10 applications, so no rate is shown" : "Reply rate"}>{percent(g.rate)}<span className="sr"> {g.rate === null ? "applications, too few for a rate" : "reply rate"}</span></span>
              <span className="val">{g.applied}<span className="sr"> applied</span></span>
            </li>
          ))}
        </ul>
        {!applied && <p className="muted">No applications to group yet.</p>}
        {speed.known > 0 && (
          <p className="speed-line"><span><b>{speed.within48}</b> of {speed.known} sent within 48 hours of posting</span><Link className="link" href="/analytics">See speed</Link></p>
        )}
      </div>
    </section>
  );
}

export function Overview() {
  const { snapshot, jobs, today, tableKey } = useBoard();
  const t = totals(jobs, today);
  // Latest activity first, so a new reply is at the top. Unknown dates go last.
  const applied = useMemo(() => {
    const latest = (j: Job) => [j.applied_on ?? "", j.history.at(-1)?.on ?? ""].sort()[1];
    return jobs.filter((j) => j.applied).sort((a, b) => latest(b).localeCompare(latest(a)));
  }, [jobs]);
  const tabs = useMemo(() => {
    const of = (tab: Tab) => applied.filter((j) => tabOf(j, today) === tab);
    return [{ id: "all", name: "All", jobs: applied }, ...(Object.keys(TAB_NAMES) as Tab[]).map((k) => ({ id: k, name: TAB_NAMES[k], jobs: of(k) }))];
  }, [applied, today]);
  const replyRate = rate(t.replied, t.applied);
  return (
    <>
      <PageTitle icon="send" title="Applications">Every job sent from Plane, with replies and follow-ups, <LastSync />.</PageTitle>
      <div className="body">
        <Notices />
        {!snapshot.jobs.length ? (
          <section className="card empty"><b>No applications yet</b><span>They appear here after the first sync from Plane.</span></section>
        ) : (
          <div className="overview">
            <div className="stats">
              <Stat icon="send" color="#177bff" title="Applied" value={t.applied}>{t.thisWeek} this week{t.dateUnknown > 0 && ` · ${t.dateUnknown} undated`}</Stat>
              <Stat icon="reply" color={COLORS.green} title="Reply rate" value={replyRate === null ? "Too few" : `${replyRate}%`}>{t.replied} of {t.applied} replied</Stat>
              <Stat icon="clock" color={COLORS.amber} title="Follow-ups due" value={t.due}>{t.dueSoon} more in the next 7 days</Stat>
              <Stat icon="people" color={COLORS.violet} title="Interviewing" value={t.interviewing}>{plural(t.assessments, "assessment")} open</Stat>
            </div>
            <div className="pair"><Calendar jobs={jobs} today={today} /><Breakdown /></div>
            <JobTable key={tableKey} title="All applications" tabs={tabs} empty="No applications in this tab" />
          </div>
        )}
      </div>
    </>
  );
}
