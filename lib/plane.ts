/**
 * Read-only Plane client. It only ever sends GET requests.
 * Errors carry a short code and never a response body, because bodies hold private text.
 */
export type PlaneConfig = { apiKey: string; workspace: string; project: string; baseUrl?: string };

export type SyncErrorCode =
  | "config" | "plane_auth" | "plane_rate_limited" | "plane_http" | "plane_network"
  | "plane_timeout" | "plane_shape" | "plane_incomplete" | "plane_empty" | "database";

export class SyncError extends Error {
  readonly code: SyncErrorCode;
  constructor(code: SyncErrorCode) {
    super(code);
    this.name = "SyncError";
    this.code = code;
  }
}

export type PlaneItem = {
  id: string;
  name: string;
  sequence_id: number;
  /** State name, or null when it cannot be resolved. */
  state: string | null;
  labels: string[];
  start_date: string | null;
  description_html: string;
};

export type PlaneSnapshot = { projectIdentifier: string; items: PlaneItem[] };

export type PlaneDeps = {
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** Total time allowed for the whole read. */
  budgetMs?: number;
};

const PAGE_SIZE = 100;
const MAX_PAGES = 200;
const MAX_TRIES = 4;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ITEM_FIELDS = "id,name,sequence_id,state,labels,start_date,description_html";

type Json = Record<string, unknown>;

function record(value: unknown): Json {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new SyncError("plane_shape");
  return value as Json;
}

function text(value: unknown): string {
  if (typeof value !== "string") throw new SyncError("plane_shape");
  return value;
}

function uuid(value: unknown): string {
  const s = text(value);
  if (!UUID.test(s)) throw new SyncError("plane_shape");
  return s.toLowerCase();
}

export function planeConfigFromEnv(env: Record<string, string | undefined> = process.env): PlaneConfig {
  const { PLANE_API_KEY, PLANE_WORKSPACE_SLUG, PLANE_PROJECT_ID } = env;
  if (!PLANE_API_KEY || !PLANE_WORKSPACE_SLUG || !PLANE_PROJECT_ID) throw new SyncError("config");
  return {
    apiKey: PLANE_API_KEY,
    workspace: PLANE_WORKSPACE_SLUG,
    project: PLANE_PROJECT_ID,
    baseUrl: env.PLANE_API_BASE || undefined,
  };
}

export async function readPlane(config: PlaneConfig, deps: PlaneDeps = {}): Promise<PlaneSnapshot> {
  const doFetch = deps.fetch ?? fetch;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = deps.now ?? Date.now;
  const deadline = now() + (deps.budgetMs ?? 90_000);
  const root =
    `${(config.baseUrl ?? "https://api.plane.so/api/v1").replace(/\/+$/, "")}` +
    `/workspaces/${encodeURIComponent(config.workspace)}/projects/${encodeURIComponent(config.project)}/`;
  let notBefore = 0;

  async function waitUntil(time: number, code: SyncErrorCode) {
    if (time >= deadline) throw new SyncError(code);
    if (time > now()) await sleep(time - now());
  }

  /** Reset is documented as UTC epoch seconds. Retry-After is not documented, but honoured if sent. */
  function resetTime(headers: Headers): number {
    const retryAfter = Number(headers.get("retry-after"));
    if (retryAfter > 0) return now() + retryAfter * 1000;
    const reset = Number(headers.get("x-ratelimit-reset")) * 1000;
    return reset > now() ? reset + 500 : now() + 5_000;
  }

  async function get(path: string, params: Record<string, string> = {}): Promise<Json> {
    const url = new URL(path, root);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);

    for (let attempt = 1; ; attempt++) {
      await waitUntil(notBefore, "plane_rate_limited");
      const remaining = deadline - now();
      if (remaining <= 0) throw new SyncError("plane_timeout");

      let failure: SyncErrorCode;
      let retryAt = now() + 500 * 2 ** attempt;
      try {
        const res = await doFetch(url, {
          method: "GET",
          headers: { "X-API-Key": config.apiKey, Accept: "application/json" },
          redirect: "error", // never carry the key to another host
          cache: "no-store",
          signal: AbortSignal.timeout(Math.min(20_000, remaining)),
        });
        if (res.ok) {
          if (res.headers.get("x-ratelimit-remaining") === "0") notBefore = resetTime(res.headers);
          const raw = await res.text(); // a cut connection throws here and is retried
          let body: unknown;
          try {
            body = JSON.parse(raw);
          } catch {
            throw new SyncError("plane_shape");
          }
          return record(body);
        }
        await res.body?.cancel();
        if (res.status === 401 || res.status === 403) throw new SyncError("plane_auth");
        if (res.status === 429) {
          failure = "plane_rate_limited";
          retryAt = resetTime(res.headers);
        } else if (res.status >= 500) {
          failure = "plane_http";
        } else {
          throw new SyncError("plane_http");
        }
      } catch (error) {
        if (error instanceof SyncError) throw error;
        failure = "plane_network";
      }
      // A rate limit clears by itself, so only the time budget ends that wait.
      if (attempt >= MAX_TRIES && failure !== "plane_rate_limited") throw new SyncError(failure);
      await waitUntil(retryAt, failure);
    }
  }

  /** Reads every page, or throws. A short read is an error, never a smaller result. */
  async function list(path: string, params: Record<string, string> = {}): Promise<Json[]> {
    const found = new Map<string, Json>();
    const cursors = new Set<string>();
    let cursor: string | undefined;
    let expected: unknown;
    for (let page = 0; page < MAX_PAGES; page++) {
      const body = await get(path, { ...params, per_page: String(PAGE_SIZE), ...(cursor ? { cursor } : {}) });
      if (!Array.isArray(body.results) || typeof body.next_page_results !== "boolean") {
        throw new SyncError("plane_shape");
      }
      // An item added or deleted between pages shifts the rest, so one could be missed without a short count.
      if (page === 0) expected = body.total_results;
      else if (body.total_results !== expected) throw new SyncError("plane_incomplete");
      for (const entry of body.results) {
        const row = record(entry);
        found.set(uuid(row.id), row);
      }
      if (!body.next_page_results) {
        const total = body.total_results;
        if (typeof total === "number" && found.size < total) throw new SyncError("plane_incomplete");
        return [...found.values()];
      }
      const next = body.next_cursor;
      if (typeof next !== "string" || !next || cursors.has(next)) throw new SyncError("plane_incomplete");
      cursors.add(next);
      cursor = next;
    }
    throw new SyncError("plane_incomplete");
  }

  const projectIdentifier = text((await get("")).identifier).trim();
  if (!projectIdentifier) throw new SyncError("plane_shape");
  const names = (rows: Json[]) => new Map(rows.map((r) => [uuid(r.id), text(r.name)]));
  const states = names(await list("states/"));
  const labels = names(await list("labels/"));
  const rows = await list("work-items/", { fields: ITEM_FIELDS, order_by: "created_at" });

  /** Plane sends an id, or an object when the field is expanded. */
  const nameOf = (value: unknown, lookup: Map<string, string>): string | null => {
    if (typeof value === "string") return lookup.get(value.toLowerCase()) ?? null;
    const o = record(value);
    return typeof o.name === "string" ? o.name : (lookup.get(uuid(o.id)) ?? null);
  };

  return {
    projectIdentifier,
    items: rows.map((row): PlaneItem => {
      // A missing field would look like a cleared one, so treat it as a broken read.
      for (const key of ITEM_FIELDS.split(",")) if (row[key] === undefined) throw new SyncError("plane_shape");
      if (!Number.isInteger(row.sequence_id) || !Array.isArray(row.labels)) throw new SyncError("plane_shape");
      const start = row.start_date;
      if (start !== null && (typeof start !== "string" || !DAY.test(start.slice(0, 10)))) {
        throw new SyncError("plane_shape");
      }
      return {
        id: uuid(row.id),
        name: text(row.name),
        sequence_id: row.sequence_id as number,
        state: row.state === null ? null : nameOf(row.state, states),
        labels: row.labels.map((l) => {
          const name = nameOf(l, labels);
          // An unresolved label could be a track or "reference", so do not guess.
          if (name === null) throw new SyncError("plane_incomplete");
          return name;
        }),
        start_date: start === null ? null : start.slice(0, 10),
        description_html: row.description_html === null ? "" : text(row.description_html),
      };
    }),
  };
}
