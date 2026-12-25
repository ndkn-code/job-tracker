"use client";

import { useMemo, useState } from "react";
import { type EventKind, type JobEvent, jobEvents, recentActivity } from "../lib/activity.ts";
import type { Job } from "../lib/board.ts";
import { addDays, chicagoTime, longDate, numericDate } from "../lib/dates.ts";
import { StatusPill, plural } from "./bits.tsx";
import { Icon, type IconName } from "./icons.tsx";
import { useBoard } from "./shell.tsx";

const ICONS: Record<EventKind, IconName> = {
  due: "clock", posted: "briefcase", added: "plus", applied: "send", status: "move", referral: "people", resume: "file", outreach: "reply",
};

const timeOf = (e: JobEvent, job: Job) => {
  const at = e.kind === "posted" ? job.posted_at : e.kind === "applied" ? job.applied_at : null;
  return at && chicagoTime(at);
};

/** Everything that happened to one job, newest first, with what comes next on top. */
export function Timeline({ job, today }: { job: Job; today: string }) {
  const { upcoming, dated, undated } = jobEvents(job, today);
  const row = (e: JobEvent, i: number) => {
    const time = timeOf(e, job);
    return (
      <li key={`${e.kind}-${i}`} className={e.kind === "due" ? "due" : ""}>
        <span className="tile"><Icon name={ICONS[e.kind]} size={12} /></span>
        <span className="what"><span>{e.title}</span>{e.detail && <small>{e.detail}</small>}</span>
        <span className="when num">{e.on ? numericDate(e.on) : e.kind === "applied" ? "Date unknown" : ""}{time && <small>{time}</small>}</span>
      </li>
    );
  };
  return (
    <>
      <h3 className="label">Activity</h3>
      {upcoming.length + dated.length > 0 ? <ol className="log">{[...upcoming, ...dated].map(row)}</ol> : undated.length === 0 && <p className="muted">Nothing recorded yet.</p>}
      {undated.length > 0 && (
        <>
          <p className="muted log-note">Already on record, date not known</p>
          <ul className="log">{undated.map(row)}</ul>
        </>
      )}
    </>
  );
}

const FIRST = 12;
const MORE = 25;

export function RecentActivity() {
  const { jobs, today, open } = useBoard();
  const [limit, setLimit] = useState(FIRST);
  const all = useMemo(() => recentActivity(jobs, today), [jobs, today]);
  const perDay = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of all) counts.set(e.on, (counts.get(e.on) ?? 0) + 1);
    return counts;
  }, [all]);
  const shown = all.slice(0, limit);
  const days = [...new Set(shown.map((e) => e.on))];
  const name = (day: string) => (day === today ? "Today" : day === addDays(today, -1) ? "Yesterday" : longDate(day));
  return (
    <section className="card activity">
      <div className="card-head"><h2>Recent activity</h2></div>
      {days.map((day) => (
        <div key={day}>
          <h3 className="day">{name(day)}<span className="count">{perDay.get(day)}<span className="sr"> {perDay.get(day) === 1 ? "entry" : "entries"}</span></span></h3>
          <ol>
            {shown.filter((e) => e.on === day).map((e, i) => (
              <li key={`${e.job.identifier}-${e.kind}-${i}`}>
                <button type="button" onClick={() => open(e.job)}>
                  <span className="tile"><Icon name={ICONS[e.kind]} size={12} /></span>
                  <span className="what">
                    <span className="clip">{e.job.company}</span>
                    <small className="two">{e.kind === "status" ? (e.from ? `Was ${e.from}` : "Status recorded") : [e.title, e.detail].filter(Boolean).join(" · ")}</small>
                  </span>
                  {e.status && <StatusPill status={e.status} />}
                </button>
              </li>
            ))}
          </ol>
        </div>
      ))}
      {!all.length && <div className="empty"><b>Nothing yet</b><span>Applications and changes appear here after a sync.</span></div>}
      {all.length > shown.length && (
        <div className="more">{shown.length} of {plural(all.length, "entry", "entries")}<button className="btn" type="button" onClick={() => setLimit(limit + MORE)}>Show more</button></div>
      )}
    </section>
  );
}
