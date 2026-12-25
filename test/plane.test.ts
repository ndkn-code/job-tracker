import { expect, test } from "vitest";
import { planeConfigFromEnv, readPlane } from "../lib/plane.ts";
import { FakePlane } from "./fake-plane.ts";
import { ITEMS, manyItems } from "./fixtures.ts";
import { config } from "./helpers.ts";

function clock(start = 1_800_000_000_000) {
  let t = start;
  const slept: number[] = [];
  return { slept, now: () => t, sleep: async (ms: number) => void (slept.push(ms), (t += ms)) };
}
const read = (plane: FakePlane, c = clock()) => readPlane(config, { fetch: plane.fetch, sleep: c.sleep, now: c.now });
const isItems = (u: URL) => u.pathname.endsWith("/work-items/");

test("reads every page, with GET only and the key in a header", async () => {
  const plane = new FakePlane(manyItems(250));
  const { items, projectIdentifier } = await read(plane);
  expect(items).toHaveLength(250);
  expect(new Set(items.map((i) => i.id)).size).toBe(250);
  expect(projectIdentifier).toBe("DEMO");
  const pages = plane.calls.filter((c) => isItems(c.url));
  expect(pages.map((c) => c.url.searchParams.get("cursor"))).toEqual([null, "100:1:0", "100:2:0"]);
  for (const { url, init } of plane.calls) {
    expect(init.method).toBe("GET");
    expect(init.redirect).toBe("error");
    expect((init.headers as Record<string, string>)["X-API-Key"]).toBe("test-key");
    expect(url.href).not.toContain("test-key");
  }
});

test("waits for the rate limit reset after a 429, then continues", async () => {
  const plane = new FakePlane(ITEMS);
  const c = clock();
  let limited = false;
  plane.intercept = (url) => {
    if (!isItems(url) || limited) return;
    limited = true;
    return new Response("slow down", { status: 429, headers: { "X-RateLimit-Reset": String(c.now() / 1000 + 30) } });
  };
  expect((await read(plane, c)).items).toHaveLength(17);
  expect(c.slept).toEqual([30_500]);
});

test("pauses before the next request when none remain", async () => {
  const plane = new FakePlane(ITEMS);
  const c = clock();
  plane.intercept = (_url, call) =>
    call === 1
      ? Response.json(
          { identifier: "DEMO" },
          { headers: { "X-RateLimit-Remaining": "0", "X-RateLimit-Reset": String(c.now() / 1000 + 10) } },
        )
      : undefined;
  await read(plane, c);
  expect(c.slept).toEqual([10_500]);
});

test("retries a server error, and gives up in the end", async () => {
  const plane = new FakePlane(ITEMS);
  plane.intercept = (_url, call) => (call === 2 ? new Response("", { status: 503 }) : undefined);
  expect((await read(plane)).items).toHaveLength(17);
  plane.intercept = () => new Response("", { status: 503 });
  await expect(read(plane)).rejects.toMatchObject({ code: "plane_http" });
});

test("gives up when the rate limit reset is past the time budget", async () => {
  const plane = new FakePlane(ITEMS);
  const c = clock();
  plane.intercept = () => new Response("", { status: 429, headers: { "Retry-After": "600" } });
  await expect(read(plane, c)).rejects.toMatchObject({ code: "plane_rate_limited" });
  expect(c.slept).toEqual([]);
});

test.each([
  ["a rejected key", () => new Response("secret body", { status: 401 }), "plane_auth"],
  ["bad JSON", () => new Response("<html>secret body"), "plane_shape"],
  ["fewer items than the stated total", () => Response.json({ results: [], next_page_results: false, total_results: 5 }), "plane_incomplete"],
  ["a missing next cursor", () => Response.json({ results: [], next_page_results: true }), "plane_incomplete"],
  ["an item without its fields", () => Response.json({ results: [{ id: "00000001-0000-4000-8000-000000000001", name: "x" }], next_page_results: false }), "plane_shape"],
])("fails on %s without quoting the response", async (_name, response, code) => {
  const plane = new FakePlane(ITEMS);
  plane.intercept = (url) => (isItems(url) ? response() : undefined);
  const error = (await read(plane).catch((e: unknown) => e)) as Error;
  expect(error).toMatchObject({ code });
  expect(error.message).not.toContain("secret");
});

test("missing keys are a config error", () => {
  expect(() => planeConfigFromEnv({ PLANE_API_KEY: "x" })).toThrow("config");
});

test("keeps waiting through a rate limit that names no reset time", async () => {
  const plane = new FakePlane(ITEMS);
  let clock = 0;
  let refusals = 0;
  plane.intercept = () => (clock < 60_000 ? (refusals++, new Response("", { status: 429 })) : undefined);
  const result = await readPlane(config, { fetch: plane.fetch, now: () => clock, sleep: async (ms) => void (clock += ms) });
  expect(refusals).toBeGreaterThan(4);
  expect(result.items.length).toBe(ITEMS.length);
});
