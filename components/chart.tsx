"use client";

import { useState } from "react";
import { longDate, shortDate } from "../lib/dates.ts";
import type { Week } from "../lib/metrics.ts";
import { plural } from "./bits.tsx";

const niceTop = (max: number) => {
  for (const step of [4, 10, 20, 30, 40, 50, 60, 80, 100, 150, 200, 300, 400, 500]) if (max <= step) return step;
  return Math.ceil(max / 200) * 200;
};

const describe = (w: Week) => `${w.applied} sent · ${w.replied} replied`;

/** Applications per week, with an amber line at how many of them got a reply. Arrow keys move between weeks. */
export function WeekChart({ weeks, height = 118, label }: { weeks: Week[]; height?: number; label: string }) {
  const [at, setAt] = useState(weeks.length - 1);
  const on = Math.min(at, weeks.length - 1);
  const top = niceTop(Math.max(1, ...weeks.map((w) => w.applied)));
  const every = weeks.length > 14 ? 4 : 3;
  const move = (e: React.KeyboardEvent) => {
    const to = { ArrowLeft: on - 1, ArrowRight: on + 1, Home: 0, End: weeks.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setAt(Math.max(0, Math.min(weeks.length - 1, to)));
  };
  return (
    <div className="chart">
      <div className="y" style={{ height }} aria-hidden="true">
        <span style={{ top: 0 }}>{top}</span>
        <span style={{ top: "50%" }}>{top / 2}</span>
        <span style={{ top: "100%" }}>0</span>
      </div>
      <div
        className="bars" style={{ height }} tabIndex={0} role="slider" aria-label={label} aria-orientation="horizontal"
        aria-valuemin={1} aria-valuemax={weeks.length} aria-valuenow={on + 1}
        aria-valuetext={`Week of ${longDate(weeks[on].start)}: ${describe(weeks[on])}`}
        onKeyDown={move} onPointerLeave={() => setAt(weeks.length - 1)}
      >
        <span className="gl" style={{ top: 0 }} />
        <span className="gl" style={{ top: "50%" }} />
        {weeks.map((w, i) => {
          const share = (w.applied / top) * 100;
          const side = i > weeks.length * 0.7 ? "right" : i < weeks.length * 0.3 ? "left" : "";
          return (
            <div key={w.start} className={`bar ${i === on ? "on" : ""}`} onPointerEnter={() => setAt(i)}>
              <span className="lane" />
              {w.applied > 0 && (
                <span className="fill" style={{ height: `${share}%` }}>
                  {w.replied > 0 && <span className="mark" style={{ bottom: `calc(${(w.replied / w.applied) * 100}% - 1px)` }} />}
                </span>
              )}
              {i === on && (
                <span className={`tip on ${side}`} style={{ bottom: `calc(${share}% + 6px)` }}>
                  {i < weeks.length - 1 && `${shortDate(w.start)} · `}{describe(w)}
                </span>
              )}
            </div>
          );
        })}
      </div>
      <div className="x" aria-hidden="true">
        {weeks.map((w, i) => (
          <span key={w.start} className={i === weeks.length - 1 ? "on" : ""}>
            {i === weeks.length - 1 || (i % every === 0 && i < weeks.length - 2) ? shortDate(w.start) : ""}
          </span>
        ))}
      </div>
    </div>
  );
}

export function WeekLegend() {
  return (
    <span className="legend">
      <span><i className="key" style={{ background: "var(--blue)" }} />Applied</span>
      <span><i className="key" style={{ background: "var(--amber)" }} />Replied</span>
    </span>
  );
}

export function WeekTable({ weeks }: { weeks: Week[] }) {
  return (
    <table className="sr">
      <caption>Applications per week</caption>
      <thead><tr><th>Week of</th><th>Applied</th><th>Of those, replied</th></tr></thead>
      <tbody>
        {weeks.map((w) => (
          <tr key={w.start}><td>{longDate(w.start)}</td><td>{plural(w.applied, "job")}</td><td>{w.replied}</td></tr>
        ))}
      </tbody>
    </table>
  );
}
