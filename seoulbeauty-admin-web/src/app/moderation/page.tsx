import type { Metadata } from "next";
import { Suspense } from "react";
import ModerationPage from "@/components/moderation/ModerationPage";

export const metadata: Metadata = { title: "콘텐츠 심사" };

// Prerendered: the page is only a frame with no data (every number is fetched in the browser with the admin's own
// session cookie), so the router can load it before the click. Its Cache-Control stays private, no-store (next.config.ts headers), so no shared cache keeps an old page after a redeploy.

export default function Page() {
  // The page reads its state (tab, status, search, hospital, page) from the address.
  return (
    <Suspense fallback={null}>
      <ModerationPage />
    </Suspense>
  );
}
