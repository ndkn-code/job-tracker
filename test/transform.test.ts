import { expect, test } from "vitest";
import { normalizeStatus, parseName, siteFromDescription, toRecord } from "../lib/transform.ts";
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
  ["https://www.linkedin.com/jobs/1 https://jobs.lever.co/a", "Lever"],
  ["no link at all", "Other"],
])("site of %s is %s", (text, site) => {
  expect(siteFromDescription(`<p><a href="${text}">x</a></p>`)).toBe(site);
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
    is_backfilled: false, is_reference: false,
  });
});
