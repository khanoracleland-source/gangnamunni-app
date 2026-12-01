import type { Metadata } from "next";
import Dashboard from "@/components/Dashboard";

// The title template of the root layout only reaches nested routes, so this one is written out.
export const metadata: Metadata = { title: "대시보드 | 서울미녀 관리자" };

// Prerendered: the page is only a frame with no data (every number is fetched in the browser with the admin's own
// session cookie), so the router can load it before the click. Its Cache-Control stays private, no-store (next.config.ts headers), so no shared cache keeps an old page after a redeploy.

export default function Page() {
  return <Dashboard />;
}
