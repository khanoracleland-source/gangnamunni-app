import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingScreen } from "@/components/StateScreens";
import NotificationsPage from "@/components/notifications/NotificationsPage";

export const metadata: Metadata = { title: "회원 푸시 발송" };

// Prerendered: the page is only a frame with no data (every number is fetched in the browser with the admin's own
// session cookie), so the router can load it before the click. Its Cache-Control stays private, no-store (next.config.ts headers), so no shared cache keeps an old page after a redeploy.

export default function Page() {
  return (
    <Suspense fallback={<LoadingScreen text="…" />}>
      <NotificationsPage />
    </Suspense>
  );
}
