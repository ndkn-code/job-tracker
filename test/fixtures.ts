import { addDays } from "../lib/dates.ts";
import type { FakeItem } from "./fake-plane.ts";

export const PRIVATE_TEXT = "PRIVATE-MARKER needs visa sponsorship, contact pat@example.test";
const post = (host: string, ...lines: string[]) =>
  `<p>${PRIVATE_TEXT}</p><p><a href="https://${host}/jobs/1?x=1&amp;y=2">posting</a></p>${lines.map((l) => `<p>${l}</p>`).join("")}`;
const D = (day: number) => `2026-03-${String(day).padStart(2, "0")}`;

/**
 * 16 synthetic jobs plus 1 Reference item. "Today" is fixed at 2026-03-31 in tests.
 * With HISTORY below, the expected metrics in metrics.test.ts were worked out by hand from this table.
 */
export const ITEMS: FakeItem[] = [
  { n: 1, name: "Alder Test Co - Data Analyst (Austin, TX)", state: "Submitted", labels: ["Data Analyst", "resume: tailored"], start: D(2), html: post("boards.greenhouse.io", "Posted: 2026-03-02") },
  { n: 2, name: "Birch Test Co - BI Analyst (Remote)", state: "Submitted", labels: ["Data Analyst", "Business Analyst", "resume: master"], start: D(17), html: post("jobs.ashbyhq.com", "Posted: 2026-03-16") },
  { n: 3, name: "Cedar Test Co - Analyst", state: "Submitted", labels: ["Data Analyst", "resume: tailored"], start: D(18), html: post("jobs.lever.co", "Posted: 2026-03-17T23:30:00Z", "Applied: 2026-03-18T12:00:00-05:00") },
  { n: 4, name: "Dogwood Test Co - Data Analyst (Dallas, TX)", state: "Rejected", labels: ["Data Analyst", "outreach: sent", "referral", "resume: tailored", "resume: master"], start: D(2), html: post("job-boards.greenhouse.io", "Posted: 2026-02-23") },
  { n: 5, name: "Elm Test Co - Data Analyst II", state: "Interviewing", labels: ["Data Analyst", "outreach: replied"], start: D(3), html: post("boards.greenhouse.io", "Posted: 2026-02-23") },
  { n: 6, name: "Fir Test Co - Data Analyst", state: "Offer", labels: ["Data Analyst"], start: D(9), html: post("acme.wd5.myworkdayjobs.com", "Posted: 2026-03-10") },
  { n: 7, name: "Gum Test Co - Data Analyst", state: "Rejected", labels: ["Data Analyst"], start: D(9), html: post("boards.greenhouse.io", "Posted: 03/09/2026") },
  { n: 8, name: "Hazel Test Co - Data Analyst", state: "Submitted", labels: ["Data Analyst", "backfill (old board)"], start: null, html: post("careers.example.test", "Posted: 2026-03-01") },
  { n: 9, name: "Ivy Test Co - Data Analyst", state: "Assessment", labels: ["Data Analyst", "referral"], start: D(10), html: post("www.linkedin.com", "Posted: 2026-03-08T17:00:00Z", "Applied: 2026-03-10T17:00:00Z") },
  { n: 10, name: "Juniper Test Co - Data Analyst", state: "Withdrawn", labels: ["Data Analyst"], start: D(10), html: post("jobs.smartrecruiters.com") },
  { n: 11, name: "Kapok Test Co - APM", state: "Withdrawn", labels: ["APM-PM"], start: null, html: post("careers-x.icims.com") },
  { n: 12, name: "Larch Test Co - APM", state: "Approved", labels: ["APM-PM"], html: post("boards.greenhouse.io") },
  { n: 13, name: "Maple Test Co - APM", state: "Skipped", labels: ["APM-PM"] },
  { n: 14, name: "Nutmeg Test Co - Associate PM", state: "Ghosted", labels: [] },
  { n: 15, name: "Oak Test Co - Associate PM", state: "Submitted", labels: [], start: D(1), html: post("boards.greenhouse.io", "Posted: soon") },
  { n: 16, name: "Pine Test Co - Scientist", state: "Found", labels: ["Data Scientist"] },
  { n: 17, name: "Notes about interviews", state: "Reference (not a job)", labels: [] },
];

/** Job 7 interviewed before rejection. Job 10 applied before withdrawing. Job 11 never applied. */
export const HISTORY = `identifier,status,changed_on
DEMO-7,Submitted,2026-03-09
DEMO-7,Interviewing,2026-03-14
DEMO-7,Rejected,2026-03-20
DEMO-10,Submitted,2026-03-10
DEMO-10,Withdrawn,2026-03-12
DEMO-11,Approved,2026-03-10
`;

/** Volume data for the dev branch check. */
export function manyItems(count: number): FakeItem[] {
  const states = ["Submitted", "Submitted", "Rejected", "Submitted", "Assessment", "Found", "Skipped"];
  return Array.from({ length: count }, (_, i) => ({
    n: 1000 + i,
    name: `Synthetic Company ${i} - Test Role ${i % 9} (Testville)`,
    state: states[i % states.length],
    labels: [["APM-PM", "Data Analyst", "Business Analyst", "Data Scientist"][i % 4], ...[["resume: tailored"], ["resume: master", "outreach: sent"], ["referral", "outreach: sent"], [], []][i % 5]],
    start: D((i % 28) + 1),
    html: post(["boards.greenhouse.io", "jobs.lever.co", "jobs.ashbyhq.com"][i % 3], ...(i % 3 ? [`Posted: ${addDays(D((i % 28) + 1), -(i % 11))}`] : [])),
  }));
}
