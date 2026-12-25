import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, verifySession } from "./auth.ts";

export async function signedIn(): Promise<boolean> {
  return verifySession((await cookies()).get(SESSION_COOKIE)?.value);
}

/** Call this before reading any data in a page, layout or action. */
export async function requireSession(): Promise<void> {
  if (!(await signedIn())) redirect("/login");
}
