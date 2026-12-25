"use client";

import { useRef, useState } from "react";
import type { Job } from "../lib/board.ts";
import { addDays, longDate, shortDate, weekStart } from "../lib/dates.ts";
import { byDay } from "../lib/metrics.ts";
import { plural } from "./bits.tsx";
import { Icon } from "./icons.tsx";

const NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const level = (n: number) => (n >= 15 ? "l3" : n >= 5 ? "l2" : n > 0 ? "l1" : "");

/** Five weeks with today in the third. Sent applications up to today, follow-ups coming due after it. */
export function Calendar({ jobs, today }: { jobs: Job[]; today: string }) {
  const grid = useRef<HTMLDivElement>(null);
  const first = addDays(weekStart(today), -14);
  const days = Array.from({ length: 35 }, (_, i) => addDays(first, i));
  const [at, setAt] = useState(() => days.indexOf(today));
  const counts = byDay(jobs);
  const shown = days.reduce((n, d) => n + (d <= today ? (counts.get(d)?.applied ?? 0) : 0), 0);

  const move = (e: React.KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!by) return;
    e.preventDefault();
    const to = at + by;
    if (to < 0 || to > 34) return;
    setAt(to);
    grid.current?.querySelectorAll<HTMLElement>("[role=gridcell]")[to].focus();
  };

  return (
    <section className="card">
      <div className="card-head">
        <h2>Activity calendar</h2><span className="count" title="Applications sent up to today in these five weeks">{shown}</span>
        <span className="legend push">
          <span><i className="key" style={{ background: "var(--blue-1)" }} />1 to 4</span>
          <span><i className="key" style={{ background: "var(--blue-2)" }} />5 to 14</span>
          <span><i className="key" style={{ background: "var(--blue-3)" }} />15 or more</span>
          <span><i className="key" style={{ background: "var(--amber)" }} />Follow-ups due</span>
        </span>
      </div>
      <div className="cal" role="grid" aria-label="Applications sent and follow-ups due by day" ref={grid} onKeyDown={move}>
        <div className="cal-row cal-names" role="row">{NAMES.map((n) => <span key={n} role="columnheader">{n}</span>)}</div>
        {[0, 1, 2, 3, 4].map((w) => (
          <div className="cal-row" role="row" key={w}>
            {days.slice(w * 7, w * 7 + 7).map((day, d) => {
              const c = counts.get(day);
              const future = day > today;
              const n = (future ? c?.followUps : c?.applied) ?? 0;
              const parts = future
                ? n ? [`${plural(n, "follow-up")} due`] : []
                : [n ? `${n} sent` : "", c?.replies ? plural(c.replies, "reply", "replies") : "", day === today && c?.followUps ? `${plural(c.followUps, "follow-up")} due` : ""].filter(Boolean);
              const kind = [future ? (n ? "due" : "") : n ? level(n) : "past", day === today ? "today" : ""].join(" ");
              const i = w * 7 + d;
              return (
                <div key={day} role="gridcell" className={`cell ${kind}`} tabIndex={i === at ? 0 : -1} onFocus={() => setAt(i)}
                  aria-label={`${longDate(day)}${day === today ? ", today" : ""}: ${parts.join(", ") || "nothing"}`}>
                  <span>{day.endsWith("-01") ? shortDate(day) : Number(day.slice(8))}</span>
                  {day === today && <span className="today-word">Today</span>}
                  {n > 0 && <span className="what">{day !== today && !day.endsWith("-01") && <i><Icon name={future ? "clock" : "send"} size={10} width={1.6} /></i>}<b>{n}</b></span>}
                  {parts.length > 0 && <span className={`tip ${d === 0 ? "left" : d === 6 ? "right" : ""}`} aria-hidden="true">{parts.join(" · ")}</span>}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}
