import type { Metadata } from "next";
import { Overview } from "../../components/overview.tsx";
import { requireSession } from "../../lib/session.ts";

export const metadata: Metadata = { title: "Applications" };
export const maxDuration = 120; // Refresh now runs a sync from this page

export default async function OverviewPage() {
  await requireSession();
  return <Overview />;
}
