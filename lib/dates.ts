/** Plain calendar days as YYYY-MM-DD strings. No local time zone is ever involved. */
export const TIME_ZONE = "America/Chicago"; // the same zone as app_today() in SQL
const DAY_MS = 86_400_000;
const ms = (day: string) => Date.parse(`${day}T00:00:00Z`);

export const addDays = (day: string, n: number) => new Date(ms(day) + n * DAY_MS).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((ms(to) - ms(from)) / DAY_MS);
/** Monday of that week, like date_trunc('week') in Postgres. */
export const weekStart = (day: string) => addDays(day, -((new Date(ms(day)).getUTCDay() + 6) % 7));
export const todayAt = (now: number) => new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(now);

const part = (options: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" });
  return (day: string) => f.format(ms(day));
};
export const numericDate = part({ year: "numeric", month: "2-digit", day: "2-digit" });
export const shortDate = part({ month: "short", day: "numeric" });
export const longDate = part({ weekday: "long", month: "long", day: "numeric" });

export function ago(then: number, now: number): string {
  const minutes = Math.max(0, Math.round((now - then) / 60_000));
  const say = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"} ago`;
  if (minutes < 1) return "just now";
  if (minutes < 60) return say(minutes, "minute");
  if (minutes < 48 * 60) return say(Math.round(minutes / 60), "hour");
  return say(Math.round(minutes / 1440), "day");
}
