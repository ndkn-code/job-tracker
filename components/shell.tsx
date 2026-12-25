"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { logout, refreshNow } from "../app/actions.ts";
import type { Job, Snapshot, Speed } from "../lib/board.ts";
import { ago, todayAt } from "../lib/dates.ts";
import { type Filters, NO_FILTERS, RESUME_NAMES, SPEED_NAMES, applyFilters, isDue, isStale, shouldAutoSync, toCsv } from "../lib/metrics.ts";
import { plural } from "./bits.tsx";
import { Drawer } from "./drawer.tsx";
import { Icon, type IconName, Mark } from "./icons.tsx";
import { Search } from "./search.tsx";

type Toast = { id: number; title: string; detail: string; bad?: boolean };
type Board = {
  snapshot: Snapshot;
  /** Jobs after the filters. */
  jobs: Job[];
  now: number;
  today: string;
  filters: Filters;
  setFilters: (f: Filters) => void;
  query: string;
  setQuery: (q: string) => void;
  /** Searches the main table from the top bar: every job, from its first tab. */
  searchTable: (q: string) => void;
  /** Changes when searchTable is used, so the table starts again on its first tab. */
  tableKey: number;
  open: (job: Job) => void;
  toast: (title: string, detail: string, bad?: boolean) => void;
  refresh: () => void;
  refreshing: boolean;
  exportCsv: (jobs: Job[]) => void;
};

const Context = createContext<Board | null>(null);
export function useBoard(): Board {
  const board = use(Context);
  if (!board) throw new Error("useBoard needs the shell");
  return board;
}

const PAGES: { href: string; name: string; icon: IconName }[] = [
  { href: "/", name: "Overview", icon: "overview" },
  { href: "/follow-ups", name: "Follow-ups", icon: "clock" },
  { href: "/analytics", name: "Analytics", icon: "chart" },
  { href: "/sync", name: "Sync status", icon: "sync" },
];

const FAILURES: Record<string, string> = {
  config: "The Plane key is not set up yet.", plane_auth: "Plane refused the key.",
  plane_rate_limited: "Plane is limiting requests. Try again in a minute.", database: "The database did not answer.",
};

const failure = (code?: string) => (code && FAILURES[code]) ?? "Nothing was changed. See Sync status.";

/** When this browser last started a sync by itself. Shared by its tabs. */
const LAST_TRY = "auto-sync-at";
const lastTry = () => {
  try {
    return Number(localStorage.getItem(LAST_TRY)) || 0;
  } catch {
    return Infinity; // without storage a failing sync could repeat on every visit, so do not start one
  }
};

function setTheme() {
  const root = document.documentElement;
  const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  root.dataset.theme = dark ? "light" : "dark";
  document.cookie = `theme=${root.dataset.theme}; path=/; max-age=31536000; samesite=lax`;
}

export function Shell({ snapshot, serverNow, planeUrl, children }: {
  snapshot: Snapshot; serverNow: number; planeUrl: string | null; children: React.ReactNode;
}) {
  const path = usePathname();
  const router = useRouter();
  const [now, setNow] = useState(serverNow);
  const [filters, setFilters] = useState(NO_FILTERS);
  const [query, setQuery] = useState("");
  const [tableKey, setTableKey] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [note, setNote] = useState<Toast | null>(null);
  const [nav, setNav] = useState(false);
  const [account, setAccount] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const opener = useRef<HTMLElement | null>(null);
  const menu = useRef<HTMLDivElement>(null);
  const side = useRef<HTMLElement>(null);
  const burger = useRef<HTMLButtonElement>(null);
  const [lastPath, setLastPath] = useState(path);
  if (path !== lastPath) {
    // Back and Forward must not leave a job or the menu open over another page.
    setLastPath(path);
    setSelected(null);
    setNav(false);
  }

  useEffect(() => {
    let loaded = Date.now();
    // Also asks for newer rows every few minutes while the page is looked at, or a page left open would call itself
    // out of date while the hourly syncs go on. This reads the cache, not the database.
    const tick = () => {
      const at = Date.now();
      setNow(at);
      if (document.visibilityState !== "visible" || at - loaded < 5 * 60_000) return;
      loaded = at;
      router.refresh();
    };
    const timer = setInterval(tick, 30_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [router]);

  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), 5000);
    return () => clearTimeout(timer);
  }, [note]);

  useEffect(() => {
    if (!nav && !account) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !menu.current?.contains(e.target as Node)) setAccount(false);
      const at = e.target as Node;
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !side.current?.contains(at) && !burger.current?.contains(at)) setNav(false);
      if (nav && e instanceof KeyboardEvent && e.key === "Escape") burger.current?.focus();
    };
    document.addEventListener("keydown", close);
    document.addEventListener("pointerdown", close);
    return () => {
      document.removeEventListener("keydown", close);
      document.removeEventListener("pointerdown", close);
    };
  }, [nav, account]);

  useEffect(() => {
    if (nav) side.current?.querySelector<HTMLElement>(".side-close")?.focus();
  }, [nav]);

  const today = todayAt(now);
  const jobs = useMemo(() => applyFilters(snapshot.jobs, filters), [snapshot.jobs, filters]);
  const toast = useCallback((title: string, detail: string, bad = false) => setNote({ id: Date.now(), title, detail, bad }), []);
  const open = useCallback((job: Job) => {
    opener.current = document.activeElement as HTMLElement | null;
    setSelected(job.identifier);
  }, []);
  const searchTable = useCallback((q: string) => {
    setQuery(q);
    setTableKey((k) => k + 1);
    if (path !== "/") return router.push("/#applications");
    // The address is already this page, so a link would not scroll.
    requestAnimationFrame(() => document.getElementById("applications")?.scrollIntoView({ block: "start" }));
  }, [path, router]);
  const close = useCallback(() => {
    setSelected(null);
    // The page behind is inert until React has closed the drawer.
    requestAnimationFrame(() => opener.current?.focus());
  }, []);
  const refresh = useCallback(() => {
    startRefresh(async () => {
      const result = await refreshNow().catch(() => null);
      setNow(Date.now());
      if (result?.status === "ok") toast("Synced with Plane", `${plural(result.seen, "item")} read · ${plural(result.changes, "status change")}`);
      else if (result?.status === "busy") {
        toast("A sync is already running", "The numbers update when it finishes");
        setTimeout(() => router.refresh(), 10_000);
      }
      else if (result?.status === "demo") toast("Demo mode", "These are invented applications, so there is nothing to sync");
      else toast("The sync did not finish", failure(result?.status === "failed" ? result.code : undefined), true);
    });
  }, [router, toast]);
  // GitHub skips some hourly runs. Opening the site, or coming back to it, starts one sync when the data is old.
  // It is not a transition, because React would hold back page changes until it ended.
  const lastOk = snapshot.last_ok_at;
  useEffect(() => {
    const check = () => {
      if (document.visibilityState !== "visible") return;
      const at = Date.now();
      const tried = lastTry();
      if (!Number.isFinite(tried) || !shouldAutoSync(lastOk, tried, at)) return;
      localStorage.setItem(LAST_TRY, String(at));
      void refreshNow(true).catch(() => null).then((result) => {
        setNow(Date.now());
        if (result?.status === "recent") router.refresh();
        else if (result?.status === "busy") setTimeout(() => router.refresh(), 10_000);
        else if (!result || result.status === "failed") toast("The sync did not finish", failure(result?.code), true);
      });
    };
    check();
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [lastOk, router, toast]);
  const exportCsv = useCallback((list: Job[]) => {
    const url = URL.createObjectURL(new Blob(["\uFEFF", toCsv(list, today)], { type: "text/csv" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `applications-${today}.csv` });
    a.click();
    URL.revokeObjectURL(url);
    toast("CSV exported", plural(list.length, "application"));
  }, [today, toast]);

  const job = snapshot.jobs.find((j) => j.identifier === selected) ?? null;
  const due = snapshot.jobs.filter((j) => isDue(j, today)).length;
  const board: Board = { snapshot, jobs, now, today, filters, setFilters, query, setQuery, searchTable, tableKey, open, toast, refresh, refreshing, exportCsv };

  return (
    <Context value={board}>
      <div className="frame">
        <aside className={`side ${nav ? "open" : ""}`} inert={job !== null} ref={side}>
          <button className="square side-close" type="button" aria-label="Close menu" onClick={() => { setNav(false); burger.current?.focus(); }}><Icon name="close" size={13} /></button>
          <Link className="brand" href="/" onClick={() => setNav(false)}>
            <Mark />
            <span style={{ all: "unset" }}><b>Job Tracker</b><span>Private</span></span>
          </Link>
          <h2>Workspace</h2>
          <nav className="nav" aria-label="Pages">
            {PAGES.map((p) => (
              <Link key={p.href} href={p.href} aria-current={path === p.href ? "page" : undefined} onClick={() => setNav(false)}>
                <Icon name={p.icon} size={13} />{p.name}
                {p.href === "/follow-ups" && due > 0 && <span className="count">{due}<span className="sr"> due</span></span>}
              </Link>
            ))}
          </nav>
          <hr />
          <div className="nav">
            <button type="button" onClick={() => logout()}><Icon name="out" size={13} />Sign out</button>
          </div>
        </aside>
        <div className="main" inert={job !== null}>
          <div className="top">
            <button className="square burger" type="button" ref={burger} aria-label={nav ? "Close menu" : "Open menu"} aria-expanded={nav} onClick={() => setNav(!nav)}>
              <Icon name={nav ? "close" : "menu"} />
            </button>
            <Search />
            <Link className={`square ${due ? "dot" : ""}`} href="/follow-ups" aria-label={`Follow-ups, ${due} due`}><Icon name="bell" size={15} /></Link>
            <button className="square" type="button" aria-label="Switch between light and dark" onClick={setTheme}><Icon name="sun" size={15} /></button>
            <div ref={menu} style={{ position: "relative" }}>
              <button className="square avatar" type="button" aria-label="Account" aria-expanded={account} onClick={() => setAccount(!account)}>JN</button>
              {account && <div className="pop menu"><button type="button" onClick={() => logout()}><Icon name="out" />Sign out</button></div>}
            </div>
          </div>
          <main className="scroll" id="main" tabIndex={-1}>{children}</main>
        </div>
        {job && (
          <>
            <div className="dim" onClick={close} />
            <Drawer key={job.identifier} job={job} onClose={close} planeUrl={planeUrl} />
          </>
        )}
        <div className="live" role="status">
          {note && (
            <div key={note.id} className={`toast ${note.bad ? "bad" : ""}`}>
              <i><Icon name={note.bad ? "alert" : "check"} width={1.8} /></i>
              <div><b>{note.title}</b><span>{note.detail}</span></div>
              <button type="button" aria-label="Dismiss" onClick={() => setNote(null)}><Icon name="close" size={13} /></button>
            </div>
          )}
        </div>
      </div>
    </Context>
  );
}

export function PageTitle({ icon, title, exports, children }: { icon: IconName; title: string; exports?: Job[]; children: React.ReactNode }) {
  const { jobs, exportCsv, refresh, refreshing } = useBoard();
  const list = exports ?? jobs.filter((j) => j.applied);
  return (
    <header className="title">
      <span className="icon"><Icon name={icon} size={17} width={1.5} /></span>
      <div><h1>{title}</h1><p>{children}</p></div>
      <div className="actions">
        <button className="btn" type="button" disabled={!list.length} onClick={() => exportCsv(list)}><Icon name="download" />Export CSV</button>
        <button className="btn solid" type="button" disabled={refreshing} onClick={refresh}>
          <span className={refreshing ? "spin" : ""}><Icon name="sync" width={1.5} /></span>{refreshing ? "Refreshing" : "Refresh now"}
        </button>
      </div>
    </header>
  );
}

/** Things to know before reading the numbers: stale data and active filters. */
export function Notices() {
  const { snapshot, now, filters, setFilters, jobs, refresh, refreshing } = useBoard();
  const applied = (list: Job[]) => list.filter((j) => j.applied).length;
  const hidden = applied(snapshot.jobs) - applied(jobs);
  const active = filters.tracks.length || filters.speeds.length || filters.resumes.length || filters.from || filters.to || !filters.backfilled;
  const last = snapshot.last_ok_at;
  return (
    <>
      {isStale(last, now) && (
        <div className="notice" role="alert">
          <Icon name="alert" size={15} />
          <span>{last ? `The last good sync was ${ago(Date.parse(last), now)}. These numbers may be out of date.` : "Nothing has been synced from Plane yet."}</span>
          <button className="btn" type="button" disabled={refreshing} onClick={refresh}>Refresh now</button>
        </div>
      )}
      {active ? (
        <div className="chips">
          Filtered:
          {filters.tracks.map((t) => <span key={t}>{t}</span>)}
          {filters.speeds.map((s) => <span key={s}>{s === "unknown" ? "Speed unknown" : SPEED_NAMES[s as Speed]}</span>)}
          {filters.resumes.map((r) => <span key={r}>Resume: {RESUME_NAMES[r as Job["resume"]].toLowerCase()}</span>)}
          {filters.from && <span>From {filters.from}</span>}
          {filters.to && <span>To {filters.to}</span>}
          {!filters.backfilled && <span>Without backfilled jobs</span>}
          {plural(hidden, "application")} hidden
          <button className="link" type="button" onClick={() => { setFilters(NO_FILTERS); document.getElementById("main")?.focus({ preventScroll: true }); }}>Clear filters</button>
        </div>
      ) : null}
    </>
  );
}

export function LastSync() {
  const { snapshot, now } = useBoard();
  return <>{snapshot.last_ok_at ? `last synced ${ago(Date.parse(snapshot.last_ok_at), now)}` : "not synced yet"}</>;
}
