import type { Metadata } from "next";
import { Analytics } from "../../../components/pages.tsx";
import { requireSession } from "../../../lib/session.ts";

export const metadata: Metadata = { title: "Analytics" };
export const maxDuration = 120; // Refresh now runs a sync from this page

export default async function AnalyticsPage() {
  await requireSession();
  return <Analytics />;
}
