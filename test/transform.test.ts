import { expect, test } from "vitest";
import { datesFromDescription, normalizeStatus, parseName, siteFromDescription, toRecord } from "../lib/transform.ts";
import { PRIVATE_TEXT } from "./fixtures.ts";

test.each([
  ["Alder - Data Analyst (Austin, TX)", "Alder", "Data Analyst", "Austin, TX"],
  ["Alder \u2013 Analyst \u2014 Growth (Remote)", "Alder", "Analyst - Growth", "Remote"],
  ["Co-op Labs - Full-Time Analyst", "Co-op Labs", "Full-Time Analyst", null],
  ["Alder", "Alder", null, null],
  ["Alder (Austin)", "Alder", null, "Austin"],
  ["Alder - Analyst (BI) (Austin)", "Alder", "Analyst (BI)", "Austin"],
  ["Alder - ", "Alder", null, null],
  ["   ", "Unknown company", null, null],
  ["Alder - Analyst (no visa sponsorship)", "Alder", "Analyst", null],
  ["Alder - Analyst (Austin) [H1B ok]", "Alder", "Analyst", "Austin"],
  ["Alder - Analyst - needs sponsorship", "Alder", "Analyst", null],
  ["Alder no sponsorship", "Alder", null, null],
  ["Alder - Analyst pat@example.test", "Alder", "Analyst", null],
  ["Visa - Data Analyst (Austin)", "Visa", "Data Analyst", "Austin"],
  ["Visa - Product Manager, Visa Direct (Austin, TX)", "Visa", "Product Manager, Visa Direct", "Austin, TX"],
  ["Alder - Product Manager, Sponsored Products (Seattle, WA)", "Alder", "Product Manager, Sponsored Products", "Seattle, WA"],
  ["Alder - Sponsored Programs Analyst (Houston, TX)", "Alder", "Sponsored Programs Analyst", "Houston, TX"],
  ["Alder - Plan Sponsor Data Analyst (Westlake, TX)", "Alder", "Plan Sponsor Data Analyst", "Westlake, TX"],
  ["Alder - Analyst, Works With Sponsors (NYC)", "Alder", "Analyst, Works With Sponsors", "NYC"],
  ["Alder - Product Manager, Citizen Services (Plano, TX)", "Alder", "Product Manager, Citizen Services", "Plano, TX"],
  ["First Citizens Wealth - Commercial Business Analyst", "First Citizens Wealth", "Commercial Business Analyst", null],
  ["Alder - CPT Coding Data Analyst (Remote)", "Alder", "CPT Coding Data Analyst", "Remote"],
  ["Alder - Opt-In Marketing Analyst (Remote)", "Alder", "Opt-In Marketing Analyst", "Remote"],
  ["Alder - Analyst (Citizens Plaza, Dallas)", "Alder", "Analyst", "Citizens Plaza, Dallas"],
  ["Alder - Data Analyst, H1B ok (Austin, TX)", "Alder", "Data Analyst", "Austin, TX"],
  ["Alder - Data Analyst (Austin, TX, no visa)", "Alder", "Data Analyst", "Austin, TX"],
  ["Alder - Data Analyst (visa)", "Alder", "Data Analyst", null],
  ["Alder - Data Analyst - does not sponsor", "Alder", "Data Analyst", null],
  ["Alder - Data Analyst, will sponsor H1B (NYC)", "Alder", "Data Analyst", "NYC"],
  ["Alder - Data Analyst, US citizens only (NYC)", "Alder", "Data Analyst", "NYC"],
  ["Alder - Data Analyst, OPT/CPT ok", "Alder", "Data Analyst", null],
  ["Alder - Data Analyst, STEM OPT eligible", "Alder", "Data Analyst", null],
  ["Alder - Data Analyst, work authorization required", "Alder", "Data Analyst", null],
  ["Alder H1B friendly - Data Analyst", "Alder", "Data Analyst", null],
  ["Alder sponsors visas - Data Analyst", "Alder", "Data Analyst", null],
  ["Data Analyst at Alder, OPT ok", "Data Analyst at Alder", null, null],
  ["Alder: Data Analyst, visa required", "Alder: Data Analyst", null, null],
  ["Alder - opt-in analyst, needs H1B", "Alder", "opt-in analyst", null],
])("parses %j", (name, company, role, location) => {
  expect(parseName(name)).toEqual({ company, role, location });
});

test.each([
  ["https://boards.greenhouse.io/a/1", "Greenhouse"],
  ["https://jobs.ashbyhq.com/a", "Ashby"],
  ["https://jobs.lever.co/a", "Lever"],
  ["https://jobs.smartrecruiters.com/a", "SmartRecruiters"],
  ["https://a.wd1.myworkdayjobs.com/x", "Workday"],
  ["https://www.linkedin.com/jobs/view/1", "LinkedIn"],
  ["https://careers-a.icims.com/jobs/1", "iCIMS"],
  ["https://apply.workable.com/a/j/1/", "Workable"],
  ["https://ats.rippling.com/a/jobs/1", "Rippling"],
  ["https://www.rippling.com/careers", "Other"],
  ["https://careers.example.test/jobs?gh_jid=123", "Greenhouse"],
  ["https://careers.example.test/jobs?a=1&amp;gh_jid=123", "Greenhouse"],
  ["https://careers.example.test/jobs?gh_jid=", "Other"],
  ["https://careers.example.test/1", "Other"],
  ["https://greenhouse.io.example.test/1", "Other"],
  ["https://notlever.co/1", "Other"],
  ["https://www.linkedin.com/in/someone", "Other"],
  ["https://www.linkedin.com/company/alder", "Other"],
  ["https://www.linkedin.com/posts/alder-1", "Other"],
  ["https://www.linkedin.com/comm/jobs/view/1", "LinkedIn"],
  ["https://www.linkedin.com/jobs/1 https://jobs.lever.co/a", "Lever"],
  ["no link at all", "Other"],
])("site of %s is %s", (text, site) => {
  expect(siteFromDescription(`<p><a href="${text}">x</a></p>`)).toBe(site);
});

test("a long title is cut without splitting an emoji", () => {
  const { role } = parseName(`Alder - ${"x".repeat(199)}\u{1F680} y`);
  expect(role).toBe(`${"x".repeat(199)}\u{1F680}`);
});

test("unknown and missing states become Other", () => {
  expect(normalizeStatus("Ghosted")).toBe("Other");
  expect(normalizeStatus(null)).toBe("Other");
  expect(normalizeStatus(" needs  jack ")).toBe("Needs Jack");
});

test("the stored record has only the allowed fields and no private text", () => {
  const record = toRecord(
    {
      id: "x", name: "Alder - Analyst", sequence_id: 4, state: "Submitted", start_date: null,
      labels: ["Data Analyst", "APM-PM", "outreach: sent", "some private label"],
      description_html: `${PRIVATE_TEXT} https://jobs.lever.co/a`,
    },
    "DEMO",
  );
  expect(record).toEqual({
    id: "x", identifier: "DEMO-4", company: "Alder", role: "Analyst", location: null, status: "Submitted",
    tracks: ["APM-PM", "Data Analyst"], site: "Lever", outreach: "sent", applied_on: null,
    posted_on: null, posted_at: null, applied_at: null, resume: null, referral: false, is_backfilled: false, is_reference: false,
  });
});

const NOW = Date.parse("2026-03-31T18:00:00Z");
const dates = (html: string, applied: string | null = "2026-03-20") => datesFromDescription(html, applied, NOW);
const none = { posted_on: null, posted_at: null, applied_at: null };

test.each([
  ["<p>Posted: 2026-03-19</p>", "2026-03-19", null],
  ["<p>Notes</p><p><strong>Posted:</strong> 2026-03-19</p><p>More</p>", "2026-03-19", null],
  ["<p>Link<br/>Posted: 2026-03-19<br>More</p>", "2026-03-19", null],
  ["<ul><li>Posted:&nbsp;2026-03-19</li></ul>", "2026-03-19", null],
  ["Notes\nPosted: 2026-03-19\n", "2026-03-19", null],
  ["<p>Posted: 2026-03-19T14:05:00Z</p>", "2026-03-19", "2026-03-19T14:05:00.000Z"],
  ["<p>Posted: 2026-03-19T02:05:00Z</p>", "2026-03-18", "2026-03-19T02:05:00.000Z"], // the evening before in Chicago
  ["<p>Posted: 2026-03-19T14:05:00.123-04:00</p>", "2026-03-19", "2026-03-19T18:05:00.123Z"],
  ["<p>Posted: 2026-03-20</p>", "2026-03-20", null],
  ["<p>Posted: 2026-03-19</p><p>Posted: 2026-03-19</p>", "2026-03-19", null],
])("reads the posting date in %s", (html, posted_on, posted_at) => {
  expect(dates(html)).toEqual({ posted_on, posted_at, applied_at: null });
});

test.each([
  "<p>Posting: https://jobs.lever.co/a/2026-03-19</p>",
  "<p>It was Posted: 2026-03-19</p>",
  "<p>Posted: 2026-03-19 or so</p>",
  "<p>some text\nPosted: 2026-03-19</p>", // one paragraph, whatever the source looks like
  "<!-- <p>Posted: 2026-03-19</p> -->",
  "<p title='Posted: 2026-03-19'>x</p>",
  "<p>Posted:</p><p>2026-03-19</p>",
  "<p>Posted 2026-03-19</p>",
  "<p>Posted: 03/19/2026</p>",
  "<p>Posted: 2026-3-19</p>",
  "<p>Posted: 2026-02-30</p>",
  "<p>Posted: 2026-03-19T14:05:00</p>", // no zone
  "<p>Posted: 2026-03-19T25:05:00Z</p>",
  "<p>Posted: 2026-02-30T14:05:00Z</p>",
  "<p>Posted: 3 days ago</p>",
  "<p>Posted: 2026-03-18</p><p>Posted: 2026-03-19</p>", // two answers
  "<p>Posted: 2026-03-21</p>", // after applying
  "<p>Posted: 2026-03-19T14:05:00Z</p><p>Posted: soon</p>",
])("treats the posting date in %s as unknown", (html) => {
  expect(dates(html)).toEqual(none);
});

test("a posting date in the future is unknown, also for a job not applied to yet", () => {
  expect(dates("<p>Posted: 2026-03-31</p>", null).posted_on).toBe("2026-03-31");
  expect(dates("<p>Posted: 2026-04-01</p>", null)).toEqual(none);
  expect(dates("<p>Posted: 2026-03-31T18:00:01Z</p>", null)).toEqual(none);
});

test("the applied time counts only with a zone and on the applied date in Chicago", () => {
  const at = (line: string) => dates(`<p>${line}</p>`).applied_at;
  expect(at("Applied: 2026-03-20T09:30:00-05:00")).toBe("2026-03-20T14:30:00.000Z");
  expect(at("Applied: 2026-03-21T03:30:00Z")).toBe("2026-03-21T03:30:00.000Z"); // still the 20th in Chicago
  expect(at("Applied: 2026-03-21T09:30:00Z")).toBeNull();
  expect(at("Applied: 2026-03-20T09:30:00")).toBeNull();
  expect(at("Applied: 2026-03-20")).toBeNull();
  expect(dates("<p>Applied: 2026-03-20T09:30:00Z</p>", null).applied_at).toBeNull();
  // Posted later on the same day than the application.
  expect(dates("<p>Applied: 2026-03-20T14:00:00Z</p><p>Posted: 2026-03-20T15:00:00Z</p>")).toMatchObject({ posted_on: null, posted_at: null });
});

test.each([
  [["resume: tailored"], "tailored", false],
  [["Resume:Master", "Referral"], "master", true],
  [["resume: tailored", "resume: master"], null, false],
  [["referral bonus", "resume"], null, false],
])("labels %j", (labels, resume, referral) => {
  const item = { id: "x", name: "Alder", sequence_id: 1, state: "Submitted", start_date: null, labels, description_html: "" };
  expect(toRecord(item, "DEMO")).toMatchObject({ resume, referral });
});
