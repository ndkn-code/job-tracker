import { expect, test } from "vitest";
import * as auth from "../lib/auth.ts";
import { OVERALL, PER_ADDRESS, dbLimiter, memoryLimiter, withFallback } from "../lib/login-limit.ts";
import { testDb } from "./helpers.ts";

const env = { AUTH_PASSWORD_HASH: auth.hashPassword("correct horse battery"), SESSION_SECRET: "x".repeat(40) };

test("only the right password passes, and hashes are salted", () => {
  expect(auth.verifyPassword("correct horse battery", env)).toBe(true);
  expect(auth.verifyPassword("correct horse batterz", env)).toBe(false);
  expect(auth.verifyPassword("", env)).toBe(false);
  expect(auth.hashPassword("a")).not.toBe(auth.hashPassword("a"));
  expect(env.AUTH_PASSWORD_HASH).not.toContain("$"); // .env files expand it
});

test("missing or weak settings lock everyone out", () => {
  for (const bad of [{}, { ...env, SESSION_SECRET: "short" }, { ...env, AUTH_PASSWORD_HASH: "plain" }]) {
    expect(auth.loginConfigured(bad)).toBe(false);
    expect(auth.verifyPassword("correct horse battery", bad)).toBe(false);
    expect(auth.verifySession(auth.createSession(env), bad)).toBe(false);
    expect(() => auth.createSession(bad)).toThrow();
  }
});

test("a session is valid until it expires, is altered, or the password changes", () => {
  const now = 1_800_000_000_000;
  const token = auth.createSession(env, now);
  expect(auth.verifySession(token, env, now)).toBe(true);
  expect(auth.verifySession(token, env, now + auth.SESSION_SECONDS * 1000 + 1)).toBe(false);
  const [v, exp, ...rest] = token.split(".");
  expect(auth.verifySession([v, Number(exp) + 9, ...rest].join("."), env, now)).toBe(false);
  expect(auth.verifySession(token.slice(0, -1) + (token.endsWith("A") ? "B" : "A"), env, now)).toBe(false);
  expect(auth.verifySession(undefined, env, now)).toBe(false);
  expect(auth.verifySession(token, { ...env, AUTH_PASSWORD_HASH: auth.hashPassword("new") }, now)).toBe(false);
});

test("the database limiter blocks one address, recovers, and has an overall cap", async () => {
  const db = await testDb();
  const limit = dbLimiter(db);
  for (let i = 0; i < PER_ADDRESS; i++) expect(await limit.take("a")).toBe(true);
  expect(await limit.take("a")).toBe(false);
  expect(await limit.take("b")).toBe(true);
  await db.query("update login_attempts set window_start = now() - interval '16 minutes' where key = 'a'");
  expect(await limit.take("a")).toBe(true);
  await limit.clear("a");
  expect(await db.query("select 1 from login_attempts where key = 'a'")).toEqual([]);
  await db.query("update login_attempts set attempts = $1 where key = 'overall'", [OVERALL]);
  expect(await limit.take("c")).toBe(false);
  await db.close();
});

test("when the database is down the memory limiter still limits", async () => {
  const down = { take: () => Promise.reject(new Error("down")), clear: () => Promise.reject(new Error("down")) };
  const limit = withFallback(down, memoryLimiter());
  for (let i = 0; i < PER_ADDRESS; i++) expect(await limit.take("a")).toBe(true);
  expect(await limit.take("a")).toBe(false);
  await limit.clear("a");
  expect(await limit.take("a")).toBe(true);
});
