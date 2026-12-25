import type { Metadata } from "next";
import { FollowUps } from "../../../components/pages.tsx";
import { requireSession } from "../../../lib/session.ts";

export const metadata: Metadata = { title: "Follow-ups" };
export const maxDuration = 120; // Refresh now runs a sync from this page

export default async function FollowUpsPage() {
  await requireSession();
  return <FollowUps />;
}
