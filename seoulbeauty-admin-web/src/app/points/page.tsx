import type { Metadata } from "next";
import PointsPage from "@/components/points/PointsPage";

export const metadata: Metadata = { title: "포인트 관리" };

// Rendered per request; the page reads nothing from the server except who is signed in.
export const dynamic = "force-dynamic";

export default function Page() {
  return <PointsPage />;
}
