"use client";

import { useEffect, useMemo, useRef } from "react";
import type { Job } from "../lib/board.ts";
import { daysBetween, numericDate } from "../lib/dates.ts";
import { RESUME_NAMES, SPEED_NAMES, byWeek, daysToReply, daysWaiting, isDue, outcomes } from "../lib/metrics.ts";
import { Timeline } from "./activity.tsx";
import { OUTCOME_COLORS, StatusPill, Tile, plural } from "./bits.tsx";
import { WeekChart, WeekLegend, WeekTable } from "./chart.tsx";
import { Icon } from "./icons.tsx";
import { useBoard } from "./shell.tsx";

function headline(job: Job, today: string): [string, string, string] {
  const waiting = daysWaiting(job, today);
  const reply = daysToReply(job);
  const applied = job.applied_on ? `Applied ${numericDate(job.applied_on)}` : "Date unknown";
  if (!job.applied) return [job.status, "", "Not applied, so it is not in any rate"];
  if (waiting !== null) return [String(waiting), waiting === 1 ? "day waiting" : "days waiting", `${applied} · no reply yet`];
  if (reply !== null) return [String(reply), reply === 1 ? "day to first reply" : "days to first reply", `${applied} · replied ${numericDate(job.first_reply_on!)}`];
  if (job.replied) return ["Replied", "", `${applied} · ${job.first_reply_on ? `replied ${numericDate(job.first_reply_on)}` : "reply date not recorded"}`];
  return [job.phase === "open" ? "Waiting" : job.status, "", job.phase === "open" ? "Date unknown · no reply yet" : `${applied} · closed without a reply`];
}

function dueNote(job: Job, today: string): string {
  if (!job.follow_up_on) return "";
  const days = daysBetween(today, job.follow_up_on);
  if (days > 0) return `in ${plural(days, "day")}`;
  return days === 0 ? "due today" : `${plural(-days, "day")} late`;
}

export function Drawer({ job, onClose, planeUrl }: { job: Job; onClose: () => void; planeUrl: string | null }) {
  const { snapshot, today, toast } = useBoard();
  const panel = useRef<HTMLDivElement>(null);
  const track = job.tracks[0];
  // Every job of the track, because this panel can be opened for a job that the filters hide.
  const sameTrack = useMemo(() => snapshot.jobs.filter((j) => j.tracks.includes(track)), [snapshot.jobs, track]);
  const weeks = byWeek(sameTrack, today, 12);
  const ends = outcomes(sameTrack).filter((o) => o.jobs > 0);
  const undated = sameTrack.filter((j) => j.applied && !j.applied_on).length;
  // The ID comes first, because a long role is cut off at the end.
  const about = [job.identifier, job.role, job.location].filter(Boolean).join(" · ");
  const [big, unit, note] = headline(job, today);

  useEffect(() => {
    panel.current?.focus();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(job.identifier);
      toast("Job ID copied", `${job.identifier} · ${job.company}`);
    } catch {
      toast("Could not copy", `The ID is ${job.identifier}`, true);
    }
  };

  return (
    <div className="drawer" role="dialog" aria-modal="true" aria-labelledby="drawer-title" tabIndex={-1} ref={panel}>
      <header>
        <Tile name={job.company} size="lg" />
        <div style={{ minWidth: 0 }}>
          <h2 id="drawer-title" className="clip" title={job.company}>{job.company}</h2>
          <p className="two" title={about}>{about}</p>
        </div>
        <button className="square" type="button" aria-label="Close" onClick={onClose}><Icon name="close" size={12} /></button>
      </header>
      <div className="drawer-body">
        <div className="big">
          <p><b>{big}</b>{unit && <span className="unit">{unit}</span>}</p>
          <StatusPill status={job.status} due={isDue(job, today)} />
        </div>
        <p>{note}</p>

        <section className="plot">
          <div className="plot-head"><h3 style={{ fontSize: "inherit" }}>{track} · last 12 weeks</h3><WeekLegend /></div>
          <WeekChart weeks={weeks} label={`${track} applications per week`} />
          <WeekTable weeks={weeks} />
          {undated > 0 && <p className="muted" style={{ fontSize: 11.6 }}>{plural(undated, "application")} with no date {undated === 1 ? "is" : "are"} not shown.</p>}
        </section>

        <Timeline job={job} today={today} />

        <h3 className="label">Details</h3>
        <dl className="facts">
          <div><dt>Applied</dt><dd className="num">{!job.applied ? "Not applied" : job.applied_on ? numericDate(job.applied_on) : "Date unknown"}</dd></div>
          <div><dt>Posted</dt><dd className="num">{job.posted_on ? numericDate(job.posted_on) : "Unknown"}</dd></div>
          {job.speed && <div><dt>Applied after posting</dt><dd>{SPEED_NAMES[job.speed]}</dd></div>}
          <div><dt>Resume</dt><dd>{RESUME_NAMES[job.resume]}</dd></div>
          <div><dt>Referral</dt><dd>{job.referral ? "Yes" : "No"}</dd></div>
          <div><dt>Follow-up due</dt><dd className="num">{job.follow_up_on ? <>{numericDate(job.follow_up_on)}<small>{dueNote(job, today)}</small></> : job.phase === "open" && job.in_plane && !job.applied_on ? "Date unknown" : "None"}</dd></div>
          <div><dt>Track</dt><dd>{job.tracks.join(", ")}</dd></div>
          <div><dt>Job site</dt><dd><span className="tag">{job.site}</span></dd></div>
          <div><dt>Outreach</dt><dd>{{ none: "None", sent: "Sent", replied: "Sent, and they wrote back" }[job.outreach]}</dd></div>
          <div><dt>Backfilled</dt><dd>{job.is_backfilled ? "Yes, status may be old" : "No"}</dd></div>
          {!job.in_plane && <div><dt>In Plane</dt><dd>No longer listed</dd></div>}
        </dl>

        {ends.length > 0 && (
          <>
            <h3 className="label">Outcomes for {track}</h3>
            <div className="seg flat" aria-hidden="true">
              {ends.map((o) => <i key={o.name} style={{ flex: `${o.jobs} 1 0`, background: OUTCOME_COLORS[o.name] }} />)}
            </div>
            <ul className="legend wide">
              {ends.map((o) => <li key={o.name} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><i className="key" style={{ background: OUTCOME_COLORS[o.name] }} />{o.name} {o.jobs}</li>)}
            </ul>
          </>
        )}
      </div>
      <footer>
        <button className="btn" type="button" onClick={copy}><Icon name="copy" />Copy ID</button>
        {planeUrl && (
          <a className="btn solid" href={`${planeUrl}${job.identifier}/`} target="_blank" rel="noopener noreferrer"><Icon name="external" />Open in Plane</a>
        )}
      </footer>
    </div>
  );
}
