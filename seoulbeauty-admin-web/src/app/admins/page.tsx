import type { Metadata } from "next";
import AdminList from "@/components/admins/AdminList";

export const metadata: Metadata = { title: "관리자 관리" };

// Prerendered: the page is only a frame with no data (every number is fetched in the browser with the admin's own
// session cookie), so the router can load it before the click. Its Cache-Control stays private, no-store (next.config.ts headers), so no shared cache keeps an old page after a redeploy.

export default function Page() {
  return <AdminList />;
}
