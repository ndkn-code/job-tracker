import type { Db } from "./db.ts";

/** Attempts allowed per 15 minutes, for one address and for everyone together. */
export const PER_ADDRESS = 5;
export const OVERALL = 60;
const WINDOW_MS = 15 * 60_000;

export interface Limiter {
  /** Counts one attempt before the password is checked. False means refuse it. */
  take(key: string): Promise<boolean>;
  clear(key: string): Promise<void>;
}

export function memoryLimiter(now: () => number = Date.now): Limiter {
  const seen = new Map<string, { start: number; n: number }>();
  const hit = (key: string) => {
    const old = seen.get(key);
    const entry = old && now() - old.start < WINDOW_MS ? old : { start: now(), n: 0 };
    entry.n += 1;
    if (seen.size > 5000) seen.clear();
    seen.set(key, entry);
    return entry.n;
  };
  return {
    take: async (key) => {
      const own = hit(key);
      return own <= PER_ADDRESS && hit("overall") <= OVERALL;
    },
    clear: async (key) => void seen.delete(key),
  };
}

export function dbLimiter(db: Db): Limiter {
  const hit = async (key: string) => {
    const [row] = await db.query(
      `insert into login_attempts as l (key) values ($1)
       on conflict (key) do update set
         attempts = case when l.window_start < now() - interval '15 minutes' then 1 else l.attempts + 1 end,
         window_start = case when l.window_start < now() - interval '15 minutes' then now() else l.window_start end
       returning attempts`,
      [key],
    );
    return Number(row.attempts);
  };
  return {
    // An address that is already blocked does not use up the shared allowance.
    take: async (key) => (await hit(key)) <= PER_ADDRESS && (await hit("overall")) <= OVERALL,
    clear: async (key) => void (await db.query("delete from login_attempts where key = $1", [key])),
  };
}

/** Uses the second limiter when the first fails, so a sleeping database neither locks Jack out nor lifts the limit. */
export function withFallback(main: Limiter, backup: Limiter): Limiter {
  return {
    take: (key) => main.take(key).catch(() => backup.take(key)),
    clear: async (key) => {
      await Promise.allSettled([main.clear(key), backup.clear(key)]);
    },
  };
}
