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
      // A person's profile is not a job posting.
      if (!/^\/(in|pub)\//i.test(url.pathname)) sawLinkedIn = true;
    } else if (site) {
      return site;
    } else if (/^\d+$/.test(url.searchParams.get("gh_jid") ?? "")) {
      // A Greenhouse posting shown on the company's own site.
      return "Greenhouse";
    }
  }
  return sawLinkedIn ? "LinkedIn" : "Other";
}

const PRIVATE_TERMS =
  /\b(?:(?:visa|h-?1b|work)[\s-]+)?(?:sponsor\w*)\b|\bh-?1b\b|\bvisas?\b|\bgreen card\b|\bwork (?:authori[sz]ation|permit)\b|\b(?:us |u\.s\. )?citizen\w*\b|\b(?:stem[\s-]+)?(?:OPT|opt[\s-]ead)\b|\bCPT\b|\bstem[\s-]+opt\b/i;
const EMAIL = /[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+/g;
// OPT and CPT only count in capitals, so "opt" inside normal text is left alone.
const isPrivate = (s: string) => {
  const hit = PRIVATE_TERMS.exec(s)?.[0];
  return hit !== undefined && !/^(opt|cpt)$/.test(hit);
};

const tidy = (s: string) => s.replace(/\s+/g, " ").replace(/^[\s,;|-]+|[\s,;|-]+$/g, "").slice(0, 200);

/** "Company - Role (Location)", tolerating missing parts and long dashes. */
export function parseName(raw: string): Pick<ApplicationRecord, "company" | "role" | "location"> {
  const name = raw
    .replace(EMAIL, " ")
    .replace(/\b(?:no|needs?|offers?|requires?|with|visa|h-?1b)\s+(?:(?:visa|h-?1b)\s+)?sponsor(?:ship|s|ed|ing)?\b/gi, " ")
    .replace(/[([][^()[\]]*[)\]]/g, (group) => (isPrivate(group) ? " " : group));
  const [first = "", ...others] = name.split(/\s+[-\u2013\u2014|]\s+/);
  // The company comes first and may itself be called Visa, so only later parts are screened.
  let rest = others.filter((part) => !isPrivate(part)).join(" - ");
  let company = tidy(first);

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
