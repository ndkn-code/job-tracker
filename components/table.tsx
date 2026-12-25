"use client";

import { useDeferredValue, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { Job } from "../lib/board.ts";
import { addDays, numericDate } from "../lib/dates.ts";
import { FOLLOW_UP_DAYS, NO_FILTERS, RESUME_NAMES, SPEED_NAMES, daysToReply, daysWaiting, isDue } from "../lib/metrics.ts";
import { TRACKS } from "../lib/transform.ts";
import { StatusPill, Tile, plural } from "./bits.tsx";
import { Icon } from "./icons.tsx";
import { matches } from "./search.tsx";
import { useBoard } from "./shell.tsx";

const PAGE = 50;
export type TableTab = { id: string; name: string; jobs: Job[]; empty?: string };

function Waiting({ job, today }: { job: Job; today: string }) {
  if (job.phase !== "open") {
    const days = daysToReply(job);
    if (days !== null) return <span className="muted">Replied in {plural(days, "day")}</span>;
    return <span className="muted">{job.replied ? "Replied" : "Not waiting"}</span>;
  }
  const days = daysWaiting(job, today);
  if (days === null) return <span className="muted">Date unknown</span>;
  return (
    <span className={`wait ${isDue(job, today) ? "late" : ""}`}>
      <span className="track" aria-hidden="true"><i style={{ width: `${Math.min(1, days / FOLLOW_UP_DAYS) * 100}%` }} /></span>
      <span>{days} / {FOLLOW_UP_DAYS}<span className="sr"> days</span></span>
    </span>
  );
}

function Row({ job, leaving }: { job: Job; leaving?: number }) {
  const { today, open } = useBoard();
  return (
    <div className={`grid-row trow ${leaving === undefined ? "" : "leaving"}`} style={leaving === undefined ? undefined : { top: leaving }}
      role="row" data-id={leaving === undefined ? job.identifier : undefined} aria-hidden={leaving === undefined ? undefined : true}>
      <div className="who" role="cell">
        <Tile name={job.company} />
        {leaving === undefined ? <button type="button" className="two" onClick={() => open(job)}>{job.company}</button> : <span className="two">{job.company}</span>}
      </div>
      <div role="cell" className="c-role"><span className="two">{job.role ?? "Role unknown"}</span></div>
      <div role="cell" className="c-track" title={job.tracks.join(", ")}>{job.tracks[0]}{job.tracks.length > 1 && <span className="muted"> +{job.tracks.length - 1}</span>}</div>
      <div role="cell" className="c-wait"><Waiting job={job} today={today} /></div>
      <div role="cell" className="c-date num">{job.applied_on ? numericDate(job.applied_on) : "Date unknown"}</div>
      <div role="cell" className="c-speed wide">{job.speed ? SPEED_NAMES[job.speed] : "Not applied"}</div>
      <div role="cell" className="c-resume wide">{RESUME_NAMES[job.resume]}</div>
      <div role="cell" className="c-site">{job.site}</div>
      <div role="cell" className="c-status"><StatusPill status={job.status} due={isDue(job, today)} /></div>
    </div>
  );
}

function FilterPanel({ onClose }: { onClose: () => void }) {
  const { filters, setFilters, today, jobs } = useBoard();
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panel.current?.focus({ preventScroll: true });
    panel.current?.scrollIntoView({ block: "nearest" });
  }, []);
  const presets = [["All", ""], ["30 days", addDays(today, -29)], ["90 days", addDays(today, -89)]] as const;
  const checks = (legend: string, field: "tracks" | "speeds" | "resumes", options: [string, string][]) => (
    <fieldset className="checks">
      <legend>{legend}</legend>
      {options.map(([value, name]) => (
        <label key={value}>
          <input type="checkbox" checked={filters[field].includes(value)}
            onChange={(e) => setFilters({ ...filters, [field]: e.target.checked ? [...filters[field], value] : filters[field].filter((x) => x !== value) })} />
          {name}
        </label>
      ))}
    </fieldset>
  );
  return (
    <div className="pop filter" role="dialog" aria-label="Filters" tabIndex={-1} ref={panel}>
      <fieldset>
        <legend>Date applied</legend>
        <div className="presets">
          {presets.map(([name, from]) => (
            <button key={name} type="button" className="btn" aria-pressed={filters.from === from && !filters.to} onClick={() => setFilters({ ...filters, from, to: "" })}>{name}</button>
          ))}
        </div>
        <div className="range">
          <label>From<input type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => setFilters({ ...filters, from: e.target.value })} /></label>
          <label>To<input type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => setFilters({ ...filters, to: e.target.value })} /></label>
        </div>
        {(filters.from || filters.to) && <p className="muted" style={{ fontSize: 11.6 }}>Jobs without a date are left out of a date range.</p>}
      </fieldset>
      {checks("Track", "tracks", [...TRACKS, "Unlabeled"].map((t) => [t, t]))}
      {checks("Applied after posting", "speeds", Object.entries(SPEED_NAMES))}
      {checks("Resume", "resumes", Object.entries(RESUME_NAMES))}
      <label><input type="checkbox" checked={filters.backfilled} onChange={(e) => setFilters({ ...filters, backfilled: e.target.checked })} />Include backfilled jobs</label>
      <footer>
        <button className="link" type="button" onClick={() => setFilters(NO_FILTERS)}>Clear</button>
        <span>{plural(jobs.filter((j) => j.applied).length, "application")}</span>
        <button className="btn solid" type="button" onClick={onClose}>Done</button>
      </footer>
    </div>
  );
}

const COLUMNS = ["Company", "Role", "Track", "Days waiting", "Applied", "Speed", "Resume", "Job site", "Status"];
const WIDE = ["Speed", "Resume"]; // shown when the table has room
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function JobTable({ title, tabs, empty }: { title: string; tabs: TableTab[]; empty: string }) {
  const { snapshot, query, setQuery, filters, exportCsv } = useBoard();
  const [tabId, setTab] = useState(tabs[0].id);
  const [limit, setLimit] = useState(PAGE);
  const [filtering, setFiltering] = useState(false);
  const [leaving, setLeaving] = useState<{ job: Job; top: number }[]>([]);
  const body = useRef<HTMLDivElement>(null);
  const tools = useRef<HTMLDivElement>(null);
  const filterButton = useRef<HTMLButtonElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const before = useRef<Map<string, number> | null>(null);
  const search = useDeferredValue(query);
  const id = useId();
  const tab = tabs.find((t) => t.id === tabId) ?? tabs[0];
  const list = tab.jobs.filter((j) => matches(j, search));
  const rows = list.slice(0, limit);
  const unapplied = search.trim() && !list.length ? snapshot.jobs.filter((j) => !j.applied && matches(j, search)).length : 0;
  const active = filters.tracks.length + filters.speeds.length + filters.resumes.length + (filters.from || filters.to ? 1 : 0) + (filters.backfilled ? 0 : 1);

  const place = () => {
    const map = new Map<string, number>();
    body.current?.querySelectorAll<HTMLElement>("[data-id]").forEach((el) => map.set(el.dataset.id!, el.offsetTop));
    return map;
  };

  const choose = (next: TableTab) => {
    if (next.id === tab.id) return;
    if (!still()) {
      const old = place();
      const stay = new Set(next.jobs.filter((j) => matches(j, search)).slice(0, PAGE).map((j) => j.identifier));
      before.current = old;
      setLeaving(rows.filter((j) => !stay.has(j.identifier)).slice(0, 14).map((job) => ({ job, top: old.get(job.identifier) ?? 0 })));
    }
    setTab(next.id);
    setLimit(PAGE);
  };

  // Rows that stay slide to their new place, and new rows fade in.
  useLayoutEffect(() => {
    const old = before.current;
    before.current = null;
    if (!old) return;
    body.current?.querySelectorAll<HTMLElement>("[data-id]").forEach((el, i) => {
      if (i > 24) return;
      const from = old.get(el.dataset.id!);
      if (from === undefined) el.animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 220, easing: "ease-out" });
      else if (from !== el.offsetTop) el.animate([{ transform: `translateY(${from - el.offsetTop}px)` }, { transform: "none" }], { duration: 300, easing: "cubic-bezier(.2, .7, .2, 1)" });
    });
    const timer = setTimeout(() => setLeaving([]), 190);
    return () => clearTimeout(timer);
  }, [tabId]);

  useLayoutEffect(() => {
    const el = strip.current;
    const move = () => {
      const on = el?.querySelector<HTMLElement>("[aria-selected=true]");
      if (!el || !on) return;
      el.style.setProperty("--x", `${on.offsetLeft}px`);
      el.style.setProperty("--w", `${on.offsetWidth}px`);
    };
    move();
    document.fonts.ready.then(move);
  }, [tabId, tabs, search]);

  useEffect(() => {
    if (!filtering) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key !== "Escape" : tools.current?.contains(e.target as Node)) return;
      setFiltering(false);
      if (e instanceof KeyboardEvent) filterButton.current?.focus();
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [filtering]);

  const onTabKey = (e: React.KeyboardEvent) => {
    const i = tabs.indexOf(tab);
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = (to + tabs.length) % tabs.length;
    choose(tabs[next]);
    strip.current?.querySelectorAll<HTMLElement>("[role=tab]")[next].focus();
  };

  return (
    <section className="card" id="applications" aria-label={title}>
      <div className="card-head table-head">
        <h2>{title}</h2>
        <div className="tabs" role="tablist" aria-label={title} ref={strip} onKeyDown={onTabKey}>
          <span className="thumb" style={{ transform: "translateX(var(--x, 0))", width: "var(--w, 0)" }} />
          {tabs.map((t) => (
            <button key={t.id} type="button" role="tab" id={`${id}-${t.id}`} aria-selected={t.id === tab.id} aria-controls={`${id}-panel`} tabIndex={t.id === tab.id ? 0 : -1} onClick={() => choose(t)}>
              {t.name} <span className="count">{search.trim() ? t.jobs.filter((j) => matches(j, search)).length : t.jobs.length}</span>
            </button>
          ))}
        </div>
        <div className="tools" ref={tools}>
          <label className="field">
            <Icon name="search" size={13} width={1.4} /><span className="sr">Search this table</span>
            <input type="search" placeholder="Search company, role, site..." value={query} onChange={(e) => { setQuery(e.target.value); setLimit(PAGE); }} />
          </label>
          <button className="btn quiet" type="button" ref={filterButton} aria-expanded={filtering} aria-haspopup="dialog" onClick={() => setFiltering(!filtering)}>
            <Icon name="filter" />Filter{active > 0 && <span className="count">{active}</span>}
          </button>
          <button className="btn quiet" type="button" disabled={!list.length} onClick={() => exportCsv(list)}><Icon name="upload" /><span className="hide-phone">Export</span><span className="sr"> this tab</span></button>
          {filtering && <FilterPanel onClose={() => { setFiltering(false); filterButton.current?.focus(); }} />}
        </div>
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${tab.id}`}>
        <div role="table" aria-label={`${title}: ${tab.name}`} aria-rowcount={list.length + 1}>
          <div role="rowgroup"><div className="grid-row thead" role="row">{COLUMNS.map((c) => <div key={c} role="columnheader" className={WIDE.includes(c) ? "wide" : undefined}>{c}</div>)}</div></div>
          <div className="tbody" role="rowgroup" ref={body}>
            {leaving.map((l) => <Row key={`leaving-${l.job.identifier}`} job={l.job} leaving={l.top} />)}
            {rows.map((j) => <Row key={j.identifier} job={j} />)}
          </div>
        </div>
        {!list.length && (
          <div className="empty">
            <b>{search.trim() ? `Nothing matches "${search.trim()}"` : (tab.empty ?? empty)}</b>
            {unapplied > 0 && <span>{unapplied === 1 ? "1 match was never applied to, so it is" : `${unapplied} matches were never applied to, so they are`} not listed here.</span>}
            {active > 0 && <span>Some jobs are hidden by the filters.</span>}
            {search.trim() && <button className="btn" type="button" onClick={() => setQuery("")}>Clear search</button>}
          </div>
        )}
        {list.length > rows.length && (
          <div className="more">Showing {rows.length} of {list.length}<button className="btn" type="button" onClick={() => setLimit(limit + PAGE)}>Show {Math.min(PAGE, list.length - rows.length)} more</button></div>
        )}
      </div>
    </section>
  );
}
