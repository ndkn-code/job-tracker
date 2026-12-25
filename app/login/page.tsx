import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "../../components/login-form.tsx";
import { signedIn } from "../../lib/session.ts";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage() {
  if (await signedIn()) redirect("/");
  return <main className="center"><LoginForm /></main>;
}
