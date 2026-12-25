"use client";

import { useActionState } from "react";
import { login } from "../app/actions.ts";
import { Mark } from "./icons.tsx";

export function LoginForm() {
  const [state, action, pending] = useActionState(login, null);
  return (
    <form className="card login" action={action}>
      <div className="brand"><Mark /><h1><b>Job Tracker</b><span>Sign in to continue</span></h1></div>
      <label>Password<input type="password" name="password" autoComplete="current-password" required autoFocus aria-describedby="login-error" /></label>
      <p id="login-error" className="error" role="alert" hidden={!state}>{state?.error}</p>
      <button className="btn solid" type="submit" disabled={pending}>{pending ? "Checking" : "Sign in"}</button>
    </form>
  );
}
