import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

/** Single-user login: a scrypt password hash in the environment and a signed session token. */
type Env = Record<string, string | undefined>;
export const SESSION_COOKIE = "jt_session";
export const SESSION_SECONDS = 30 * 24 * 3600;
const N = 2 ** 15;
const OPTIONS = { N, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

/** Colons, not dollar signs, because .env files expand "$". */
export function hashPassword(password: string, salt = randomBytes(16)): string {
  return `scrypt:${N}:${salt.toString("base64url")}:${scryptSync(password, salt, 32, OPTIONS).toString("base64url")}`;
}

function parseHash(stored: string | undefined) {
  const m = /^scrypt:32768:([\w-]{22}):([\w-]{43})$/.exec(stored ?? "");
  return m && { salt: Buffer.from(m[1], "base64url"), hash: Buffer.from(m[2], "base64url") };
}

export function loginConfigured(env: Env = process.env): boolean {
  return parseHash(env.AUTH_PASSWORD_HASH) !== null && (env.SESSION_SECRET ?? "").length >= 32;
}

export function verifyPassword(password: string, env: Env = process.env): boolean {
  const stored = parseHash(env.AUTH_PASSWORD_HASH);
  if (!stored || !loginConfigured(env) || password.length > 1024) return false;
  return timingSafeEqual(scryptSync(password, stored.salt, 32, OPTIONS), stored.hash);
}

export function keyed(value: string, env: Env = process.env): string {
  // The password hash is part of the key, so changing the password ends every session.
  return createHmac("sha256", `${env.SESSION_SECRET}|${env.AUTH_PASSWORD_HASH}`).update(value).digest("base64url");
}

export function createSession(env: Env = process.env, now = Date.now()): string {
  if (!loginConfigured(env)) throw new Error("login is not configured");
  const body = `v1.${Math.floor(now / 1000) + SESSION_SECONDS}.${randomBytes(12).toString("base64url")}`;
  return `${body}.${keyed(`session:${body}`, env)}`;
}

export function verifySession(token: string | undefined, env: Env = process.env, now = Date.now()): boolean {
  const m = /^(v1\.(\d{1,12})\.[\w-]{16})\.([\w-]{43})$/.exec(token ?? "");
  if (!m || !loginConfigured(env)) return false;
  const good = timingSafeEqual(Buffer.from(m[3]), Buffer.from(keyed(`session:${m[1]}`, env)));
  return good && Number(m[2]) * 1000 > now;
}
