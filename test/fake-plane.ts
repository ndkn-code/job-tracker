/** An in-memory stand-in for the Plane API. All content is synthetic. */
export type FakeItem = {
  n: number;
  name: string;
  state: string | null;
  labels?: string[];
  start?: string | null;
  html?: string;
};

export const uuid = (kind: number, n: number) =>
  `${kind.toString(16).padStart(8, "0")}-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;

export const STATE_NAMES = [
  "Found", "Needs Jack", "Approved", "Submitted", "Assessment", "Interviewing", "Offer",
  "Rejected", "Withdrawn", "Skipped", "Reference (not a job)", "Ghosted",
];
export const LABEL_NAMES = [
  "APM-PM", "Data Analyst", "Business Analyst", "Data Scientist", "outreach: sent",
  "outreach: replied", "backfill (old board)", "reference (not a job)",
  "referral", "resume: tailored", "resume: master",
];

const stateId = (name: string) => uuid(2, STATE_NAMES.indexOf(name) + 1);
const labelId = (name: string) => uuid(3, LABEL_NAMES.indexOf(name) + 1);

export class FakePlane {
  items: FakeItem[];
  calls: { url: URL; init: RequestInit }[] = [];
  /** Return a response to override the normal one, for failure tests. */
  intercept: (url: URL, call: number) => Response | undefined = () => undefined;

  constructor(items: FakeItem[]) {
    this.items = items;
  }

  fetch = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : input);
    this.calls.push({ url, init });
    const override = this.intercept(url, this.calls.length);
    if (override) return override;

    const path = url.pathname.replace(/^.*\/projects\/[^/]+\//, "");
    if (path === "") return Response.json({ id: uuid(9, 1), identifier: "DEMO" });
    if (path === "states/") return this.page(url, STATE_NAMES.map((name) => ({ id: stateId(name), name })));
    if (path === "labels/") return this.page(url, LABEL_NAMES.map((name) => ({ id: labelId(name), name })));
    if (path === "work-items/") {
      return this.page(
        url,
        this.items.map((i) => ({
          id: uuid(1, i.n),
          name: i.name,
          sequence_id: i.n,
          state: i.state === null ? null : stateId(i.state),
          labels: (i.labels ?? []).map(labelId),
          start_date: i.start ?? null,
          description_html: i.html ?? "",
        })),
      );
    }
    return new Response("not found", { status: 404 });
  };

  private page(url: URL, all: object[]): Response {
    const size = Number(url.searchParams.get("per_page") ?? 20);
    const page = Number((url.searchParams.get("cursor") ?? `${size}:0:0`).split(":")[1]);
    const results = all.slice(page * size, (page + 1) * size);
    const more = (page + 1) * size < all.length;
    return Response.json({
      next_cursor: `${size}:${page + 1}:0`,
      prev_cursor: `${size}:${Math.max(page - 1, 0)}:1`,
      next_page_results: more,
      prev_page_results: page > 0,
      count: results.length,
      total_pages: Math.ceil(all.length / size),
      total_results: all.length,
      results,
    });
  }
}
