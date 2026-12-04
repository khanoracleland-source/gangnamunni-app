import type { Metadata } from "next";
import { Suspense } from "react";
import SettlementPage from "@/components/settlement/SettlementPage";

export const metadata: Metadata = { title: "정산 관리" };

// A frame with no data: every number is fetched in the browser with the admin's own session cookie.
export default function Page() {
  return (
    <Suspense fallback={null}>
      <SettlementPage />
    </Suspense>
  );
}
