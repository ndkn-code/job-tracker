import type { Metadata } from "next";
import { SyncStatus } from "../../../components/pages.tsx";
import { requireSession } from "../../../lib/session.ts";

export const metadata: Metadata = { title: "Sync status" };
export const maxDuration = 120; // Refresh now runs a sync from this page

export default async function SyncPage() {
  await requireSession();
  return <SyncStatus />;
}
