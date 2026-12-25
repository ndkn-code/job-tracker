import { Shell } from "../../components/shell.tsx";
import { requireSession } from "../../lib/session.ts";
import { getSnapshot } from "../../lib/snapshot.ts";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requireSession();
  const snapshot = await getSnapshot();
  const slug = process.env.PLANE_WORKSPACE_SLUG;
  const planeUrl = slug ? `https://app.plane.so/${encodeURIComponent(slug)}/browse/` : null;
  return <Shell snapshot={snapshot} serverNow={requestTime()} planeUrl={planeUrl}>{children}</Shell>;
}

const requestTime = () => Date.now();
