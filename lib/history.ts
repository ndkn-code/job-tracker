import type { Db } from "./db.ts";
import { todayAt } from "./dates.ts";
import { STATUSES } from "./transform.ts";

export type HistoryRow = { line: number; identifier: string; status: string; changed_on: string };

function isRealDay(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
}

/** Parses `identifier,status,changed_on`. Errors name the line, never its contents. */
export function parseHistory(csv: string, today = todayAt(Date.now())): HistoryRow[] {
  const lines = csv.replace(/^\uFEFF/, "").split(/\r?\n/);
  const cells = (l: string) => l.split(",").map((c) => c.trim().replace(/^"(.*)"$/, "$1").trim());
  if (cells(lines[0]).join(",").toLowerCase() !== "identifier,status,changed_on") {
    throw new Error("line 1: the header must be identifier,status,changed_on");
  }
  const problems: string[] = [];
  const rows: HistoryRow[] = [];
  lines.slice(1).forEach((text, i) => {
    if (!text.trim()) return;
    const line = i + 2;
    const [identifier, rawStatus, changed_on, ...extra] = cells(text);
    const status = STATUSES.find((s) => s.toLowerCase() === rawStatus?.toLowerCase());
    if (extra.length || changed_on === undefined) problems.push(`line ${line}: needs exactly 3 columns`);
    else if (!/^[A-Za-z0-9_]+-\d+$/.test(identifier)) problems.push(`line ${line}: bad identifier`);
    else if (!status) problems.push(`line ${line}: unknown status`);
    else if (!isRealDay(changed_on)) problems.push(`line ${line}: bad date, use YYYY-MM-DD`);
    else if (changed_on > today) problems.push(`line ${line}: the date is in the future`);
    else rows.push({ line, identifier: identifier.toUpperCase(), status, changed_on });
  });
  if (problems.length) throw new Error(problems.join("\n"));
  return rows;
}

/** Appends past changes. Safe to run twice. Identifiers with no application are reported by line. */
export async function loadHistory(db: Db, rows: HistoryRow[]) {
  const json = JSON.stringify(rows);
  const source = `jsonb_to_recordset($1::text::jsonb) as h (line int, identifier text, status text, changed_on date)`;
  const [added, unmatched] = await db.transaction([
    {
      text: `insert into status_changes (application_id, from_status, to_status, changed_on, source)
        select a.id, lag(h.status) over (partition by a.id order by h.changed_on, h.line),
               h.status, h.changed_on, 'backfill'
        from ${source} join applications a on upper(a.identifier) = h.identifier
        order by h.line
        on conflict (application_id, to_status, changed_on) where source = 'backfill' do nothing
        returning 1 as added`,
      params: [json],
    },
    {
      text: `select h.line from ${source}
        where not exists (select 1 from applications a where upper(a.identifier) = h.identifier) order by 1`,
      params: [json],
    },
  ]);
  return {
    added: added.length,
    alreadyLoaded: rows.length - added.length - unmatched.length,
    unmatchedLines: unmatched.map((r) => Number(r.line)),
  };
}
