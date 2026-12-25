"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import type { Job } from "../lib/board.ts";
import { Tile, isFollowUp } from "./bits.tsx";
import { Icon } from "./icons.tsx";
import { useBoard } from "./shell.tsx";

export const matches = (j: Job, query: string) => {
  const q = query.trim().toLowerCase();
  return !q || [j.company, j.role, j.location, j.identifier, j.site, ...j.tracks].some((v) => v?.toLowerCase().includes(q));
};

function Marked({ text, query }: { text: string; query: string }) {
  const at = text.toLowerCase().indexOf(query.toLowerCase());
  if (at < 0) return text;
  return <>{text.slice(0, at)}<mark>{text.slice(at, at + query.length)}</mark>{text.slice(at + query.length)}</>;
}

/** Searches every job, whatever the filters say. */
export function Search() {
  const { snapshot, today, open, setQuery } = useBoard();
  const [text, setText] = useState("");
  const [shown, setShown] = useState(false);
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const id = useId();
  const q = text.trim();
  // Company names that start with the text, then ones that contain it, then other fields.
  const rank = (j: Job) => {
    const i = j.company.toLowerCase().indexOf(q.toLowerCase());
    return i === 0 ? 0 : i > 0 ? 1 : 2;
  };
  const found = q ? snapshot.jobs.filter((j) => matches(j, q)).sort((a, b) => rank(a) - rank(b)).slice(0, 5) : [];
  const visible = shown && q !== "";

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest("input, select, textarea, [role=dialog]");
      if ((e.key === "/" && !typing) || (e.key === "k" && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    const outside = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setShown(false);
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", outside);
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("pointerdown", outside);
    };
  }, []);

  const choose = (i: number) => {
    setShown(false);
    if (i < found.length) return open(found[i]);
    setQuery(q);
    setText("");
    router.push("/#applications");
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") setShown(false);
    if (!visible) return;
    const size = found.length + 1;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setAt((at + (e.key === "ArrowDown" ? 1 : size - 1)) % size);
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(Math.min(at, size - 1));
    }
  };

  return (
    <div className="search" ref={box}>
      <label className="field">
        <Icon name="search" size={12} width={1.5} />
        <span className="sr">Search companies, roles and jobs</span>
        <input
          ref={input} type="search" autoComplete="off" placeholder="Search applications..." value={text}
          role="combobox" aria-expanded={visible} aria-controls={`${id}-list`} aria-autocomplete="list"
          aria-activedescendant={visible ? `${id}-${at}` : undefined}
          onChange={(e) => { setText(e.target.value); setAt(0); setShown(true); }} onFocus={() => setShown(true)}
          onBlur={(e) => !box.current?.contains(e.relatedTarget) && setShown(false)} onKeyDown={onKey}
        />
      </label>
      {visible && (
        <div className="pop results" onPointerDown={(e) => e.preventDefault()}>
          <div role="listbox" id={`${id}-list`} aria-label="Matching jobs">
            <h3 role="presentation">{found.length ? "Applications" : "No matching jobs"}</h3>
            {found.map((j, i) => (
              <div key={j.identifier} id={`${id}-${i}`} role="option" aria-selected={i === at} onPointerMove={() => setAt(i)} onClick={() => choose(i)}>
                <Tile name={j.company} size="sm" />
                <span className="clip"><Marked text={j.company} query={q} /></span>
                <small>{isFollowUp(j, today) ? "Follow up" : j.status}</small>
              </div>
            ))}
            <hr role="presentation" />
            <div id={`${id}-${found.length}`} role="option" aria-selected={at === found.length} onPointerMove={() => setAt(found.length)} onClick={() => choose(found.length)}>
              <span className="tile sm"><Icon name="search" size={11} /></span>
              <span className="clip">Search the table</span><small className="clip">for &quot;{q}&quot;</small>
            </div>
          </div>
          <div className="hints" aria-hidden="true">
            <kbd><Icon name="move" size={12} /></kbd> to move <kbd><Icon name="enter" size={12} /></kbd> to select <kbd>esc</kbd> to close
          </div>
        </div>
      )}
    </div>
  );
}
