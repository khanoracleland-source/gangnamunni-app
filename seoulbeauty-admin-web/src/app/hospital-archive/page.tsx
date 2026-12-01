import type { Metadata } from "next";
import { Suspense } from "react";
import HospitalArchiveList from "@/components/archive/HospitalArchiveList";

export const metadata: Metadata = { title: "삭제 병원 보관함" };

// Prerendered: the page is only a frame with no data (every number is fetched in the browser with the admin's own
// session cookie), so the router can load it before the click. Its Cache-Control stays private, no-store (next.config.ts headers), so no shared cache keeps an old page after a redeploy.

export default function Page() {
  // The list reads its page and page size from the address.
  return (
    <Suspense fallback={null}>
      <HospitalArchiveList />
    </Suspense>
  );
}
