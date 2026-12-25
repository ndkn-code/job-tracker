import { isRealDay, todayAt } from "./dates.ts";
import type { PlaneItem } from "./plane.ts";

export const STATUSES = [
  "Found", "Needs Jack", "Approved", "Submitted", "Assessment", "Interviewing",
  "Offer", "Rejected", "Withdrawn", "Skipped",
] as const;
export type Status = (typeof STATUSES)[number] | "Other";

export const TRACKS = ["APM-PM", "Data Analyst", "Business Analyst", "Data Scientist"] as const;

export type Site =
  | "Greenhouse" | "Ashby" | "Lever" | "SmartRecruiters" | "Workday" | "LinkedIn" | "iCIMS"
  | "Workable" | "Rippling" | "Other";

/** Exactly what is stored. The description is not in this type, so it cannot reach the database. */
export type ApplicationRecord = {
  id: string;
  identifier: string;
  company: string;
  role: string | null;
  location: string | null;
  status: Status;
  tracks: string[];
  site: Site;
  outreach: "none" | "sent" | "replied";
  applied_on: string | null;
  /** The Chicago day of the posting, and its time when known. */
  posted_on: string | null;
  posted_at: string | null;
  /** Only a time on the day of applied_on. */
  applied_at: string | null;
  resume: "tailored" | "master" | null;
  referral: boolean;
  is_backfilled: boolean;
  is_reference: boolean;
};

type Moment = { day: string; at: string | null };

/** "2026-12-23", or a time with its zone. Anything else is null. */
function parseMoment(text: string): Moment | null {
  if (isRealDay(text)) return { day: text, at: null };
  const m = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.exec(text);
  if (!m || !isRealDay(m[1])) return null;
  const at = Date.parse(text);
  return Number.isNaN(at) ? null : { day: todayAt(at), at: new Date(at).toISOString() };
}

const BLOCK = /<\/?(?:p|div|br|hr|li|ul|ol|h[1-6]|table|thead|tbody|tr|td|th|blockquote|pre|section|article|header|footer)(?=[\s/>])[^>]*>/gi;

/** The text of each line or paragraph. A line break in HTML source is only a space. */
function linesOf(html: string): string[] {
  const text = /<[a-z]/i.test(html) ? html.replace(/<!--[\s\S]*?-->/g, "").replace(/\s+/g, " ").replace(BLOCK, "\n").replace(/<[^>]*>/g, "") : html;
  return text.replace(/&nbsp;|&#160;|\u00a0/g, " ").split(/\r?\n/).map((line) => line.trim());
}

/** The value of "Name: value" on a line of its own. Lines that disagree, or one that cannot be read, mean unknown. */
function momentFrom(lines: string[], name: "Posted" | "Applied"): Moment | null {
  const values = new Set(lines.filter((l) => l.startsWith(`${name}:`)).map((l) => l.slice(name.length + 1).trim()));
  return values.size === 1 ? parseMoment([...values][0]) : null;
}

/** Reads only the two dates. A posting date in the future or after the application is treated as unknown. */
export function datesFromDescription(html: string, appliedOn: string | null, now: number): Pick<ApplicationRecord, "posted_on" | "posted_at" | "applied_at"> {
  const lines = linesOf(html);
  const applied = momentFrom(lines, "Applied");
  const applied_at = applied?.at && applied.day === appliedOn && Date.parse(applied.at) <= now ? applied.at : null;
  const posted = momentFrom(lines, "Posted");
  const wrong = !posted || (posted.at ? Date.parse(posted.at) > now : posted.day > todayAt(now)) ||
    (appliedOn !== null && posted.day > appliedOn) || (posted.at !== null && applied_at !== null && posted.at > applied_at);
  return { posted_on: wrong ? null : posted.day, posted_at: wrong ? null : posted.at, applied_at };
}

const REFERENCE = "reference (not a job)";
const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ").replace(/\s*:\s*/g, ": ");

export function normalizeStatus(name: string | null): Status {
  return STATUSES.find((s) => name !== null && key(s) === key(name)) ?? "Other";
}

const SITE_HOSTS: [string, Site][] = [
  ["greenhouse.io", "Greenhouse"],
  ["ashbyhq.com", "Ashby"],
  ["lever.co", "Lever"],
  ["smartrecruiters.com", "SmartRecruiters"],
  ["myworkdayjobs.com", "Workday"],
  ["myworkdaysite.com", "Workday"],
  ["workday.com", "Workday"],
  ["icims.com", "iCIMS"],
  ["workable.com", "Workable"],
  ["ats.rippling.com", "Rippling"],
  ["linkedin.com", "LinkedIn"],
];

/** Reads hostnames in memory and returns only the name of the job site. */
export function siteFromDescription(html: string): Site {
  let sawLinkedIn = false;
  for (const match of html.matchAll(/https?:\/\/[^\s"'<>)\]]+/gi)) {
    let url: URL;
    try {
      url = new URL(match[0].replaceAll("&amp;", "&"));
    } catch {
      continue;
    }
    const host = url.hostname.toLowerCase();
    const site = SITE_HOSTS.find(([h]) => host === h || host.endsWith(`.${h}`))?.[1];
    if (site === "LinkedIn") {
      // Profiles, company pages and posts are not job postings.
      if (/^\/(?:comm\/)?jobs(?:\/|$)/i.test(url.pathname)) sawLinkedIn = true;
    } else if (site) {
      return site;
    } else if (/^\d+$/.test(url.searchParams.get("gh_jid") ?? "")) {
      // A Greenhouse posting shown on the company's own site.
      return "Greenhouse";
    }
  }
  return sawLinkedIn ? "LinkedIn" : "Other";
}

// Notes about visas and sponsorship, with the words around them. "Sponsored Products", "Plan Sponsor", "Visa Direct"
// and "Citizen Services" are ordinary titles, so a bare sponsor, visa or citizen is left alone.
const LEAD = String.raw`(?:\b(?:no|not|needs?|needing|offers?|requires?|with|without|provides?|will|won't|does|doesn't|do|don't|can|can't|cannot|may)\s+)*`;
const TRAIL = String.raw`(?:\s+(?:is|not|ok|okay|friendly|available|offered|required|needed|only|possible|eligible|accepted|unclear|unknown|yes|no)\b)`;
const EITHER = String.raw`(?:opt|cpt)(?:\s*(?:\/|or|and)\s*(?:opt|cpt))`;
const TOPIC = [
  String.raw`(?:visas?|h-?1b|green card|work)\s+sponsor\w*`,
  String.raw`sponsor\w*\s+(?:visas?|h-?1bs?|opt|cpt|green cards?)\b`,
  String.raw`(?:no|not|needs?|offers?|requires?|without|provides?|will|won't|doesn't|don't|can't|cannot)\s+sponsor(?:ship|s|ing)?\b`,
  String.raw`sponsorship(?=${TRAIL})`,
  String.raw`h-?1bs?\b(?:\s+(?:visas?|transfers?|holders?))?`,
  String.raw`(?:no|needs?|requires?|work|student|f-?1)\s+visas?\b`,
  String.raw`visas?(?=${TRAIL})`,
  String.raw`green cards?\b`,
  String.raw`work\s+(?:authori[sz]ation|permits?)\b`,
  String.raw`(?:us|u\.s\.|non)[\s-]+citizen(?:s|ship)?\b`,
  String.raw`citizen(?:s|ship)?(?=${TRAIL})`,
  String.raw`stem[\s-]+opt\b`,
  String.raw`${EITHER}\b`,
  String.raw`(?:opt|cpt)(?=${TRAIL})`,
].join("|");
const NOTE = new RegExp(`${LEAD}\\b(?:${TOPIC})${TRAIL}*`, "gi");
const OPT = /\bOPT\b/g; // only in capitals, so "opt-in" is left alone
const ONLY_NOTE = /^(?:visas?|sponsors?|sponsorship|opt|cpt|citizens?(?:hip)?)$/i;
const EMAIL = /[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+/g;

const tidy = (s: string) =>
  // Array.from keeps an emoji whole. Half of one is not valid text, and Postgres refuses it.
  Array.from(s.replace(/\s+/g, " ").replace(/^[\s,;|-]+|[\s,;|-]+$/g, "")).slice(0, 200).join("").trim();

const withoutNotes = (s: string) =>
  s
    .replace(NOTE, " ")
    .replace(OPT, " ")
    .replace(/\s+([,;)\]])/g, "$1")
    .replace(/([,;])(?:\s*[,;])+/g, "$1")
    .replace(/[,;]\s*([)\]])/g, "$1")
    .replace(/([([])\s*[,;]?\s*/g, "$1")
    .replace(/\(\)|\[\]/g, " ");

/** "Company - Role (Location)", tolerating missing parts and long dashes. */
export function parseName(raw: string): Pick<ApplicationRecord, "company" | "role" | "location"> {
  const [first = "", ...others] = raw.replace(EMAIL, " ").split(/\s+[-\u2013\u2014|]\s+/);
  let company = tidy(withoutNotes(first));
  // The company may itself be called Visa, so only later parts and brackets are dropped for being a bare "visa".
  const dropBare = (s: string) => s.replace(/[([]([^()[\]]*)[)\]]/g, (group, inner) => (ONLY_NOTE.test(tidy(inner)) ? " " : group));
  company = tidy(dropBare(company));
  let rest = others.map((part) => tidy(dropBare(withoutNotes(part)))).filter((part) => part && !ONLY_NOTE.test(part)).join(" - ");

  let location: string | null = null;
  const takeLocation = (s: string) => {
    const m = /^(.*\S)\s*\(([^()]+)\)\s*$/.exec(s);
    if (!m) return s;
    location = tidy(m[2]) || null;
    return m[1];
  };
  if (rest) rest = takeLocation(rest);
  else company = tidy(takeLocation(company));
  return { company: company || "Unknown company", role: tidy(rest) || null, location };
}

export function toRecord(item: PlaneItem, projectIdentifier: string, now = Date.now()): ApplicationRecord {
  const labels = new Set(item.labels.map(key));
  const tailored = labels.has("resume: tailored");
  return {
    id: item.id,
    identifier: `${projectIdentifier}-${item.sequence_id}`,
    ...parseName(item.name),
    status: normalizeStatus(item.state),
    tracks: TRACKS.filter((t) => labels.has(key(t))),
    site: siteFromDescription(item.description_html),
    outreach: labels.has("outreach: replied") ? "replied" : labels.has("outreach: sent") ? "sent" : "none",
    applied_on: item.start_date,
    ...datesFromDescription(item.description_html, item.start_date, now),
    // Neither label, or both, says nothing.
    resume: tailored === labels.has("resume: master") ? null : tailored ? "tailored" : "master",
    referral: labels.has("referral"),
    is_backfilled: labels.has("backfill (old board)"),
    is_reference: labels.has(REFERENCE) || (item.state !== null && key(item.state) === REFERENCE),
  };
}
