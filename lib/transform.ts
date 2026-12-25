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
  is_backfilled: boolean;
  is_reference: boolean;
};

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

export function toRecord(item: PlaneItem, projectIdentifier: string): ApplicationRecord {
  const labels = new Set(item.labels.map(key));
  return {
    id: item.id,
    identifier: `${projectIdentifier}-${item.sequence_id}`,
    ...parseName(item.name),
    status: normalizeStatus(item.state),
    tracks: TRACKS.filter((t) => labels.has(key(t))),
    site: siteFromDescription(item.description_html),
    outreach: labels.has("outreach: replied") ? "replied" : labels.has("outreach: sent") ? "sent" : "none",
    applied_on: item.start_date,
    is_backfilled: labels.has("backfill (old board)"),
    is_reference: labels.has(REFERENCE) || (item.state !== null && key(item.state) === REFERENCE),
  };
}
