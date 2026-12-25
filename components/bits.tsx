import type { Job } from "../lib/board.ts";
import { type Tab, tabOf } from "../lib/metrics.ts";
import { Burst } from "./icons.tsx";

export const COLORS = {
  blue: "linear-gradient(#4a7af6, #2f62ea)", sky: "var(--sky)", amber: "var(--amber)", violet: "var(--violet)",
  green: "var(--green)", red: "var(--red)", gray: "var(--gray)",
};
/** Fixed order for groups, as in the reference. */
export const SERIES = [COLORS.blue, COLORS.sky, COLORS.amber, COLORS.violet, COLORS.green];
export const OUTCOME_COLORS: Record<string, string> = {
  Waiting: COLORS.blue, Assessment: COLORS.violet, Interviewing: COLORS.sky, Rejected: COLORS.red, Offer: COLORS.green, Other: COLORS.gray,
};

const TILE_COLORS = ["#2f68ee", "#0b7fae", "#a86400", "#6a4ce2", "#0c8257", "#c23a52", "#1f2a44", "#b0452a"];

/** A monogram. Logos are never fetched, since that would tell a third party where Jack applied. */
export function Tile({ name, size = "" }: { name: string; size?: "" | "sm" | "lg" }) {
  const words = name.split(/\s+/).filter(Boolean);
  const letters = (words.length > 1 ? words[0][0] + words[1][0] : name.slice(0, 1)).toUpperCase();
  let hash = 0;
  for (const c of name) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  return (
    <span className={`tile ${size}`} aria-hidden="true">
      <i style={{ background: TILE_COLORS[hash % TILE_COLORS.length] }}>{letters}</i>
    </span>
  );
}

const PILL: Record<string, string> = {
  Submitted: "blue", Assessment: "violet", Interviewing: "violet", Offer: "green", Rejected: "red",
};

export function StatusPill({ status, due = false }: { status: string; due?: boolean }) {
  return (
    <span className={`pill ${due ? "amber" : (PILL[status] ?? "")}`}>
      <Burst />
      {due ? "Follow up" : status}
    </span>
  );
}

export const TAB_NAMES: Record<Tab, string> = {
  waiting: "Waiting", follow_up: "Follow up", replied: "Replied", closed: "Closed",
};

export const isFollowUp = (job: Job, today: string) => tabOf(job, today) === "follow_up";
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
export const percent = (value: number | null) => (value === null ? "under 10" : `${value}%`);
