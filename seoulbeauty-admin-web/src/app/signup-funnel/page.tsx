import type { Metadata } from "next";
import SignupFunnelPage from "@/components/signup-funnel/SignupFunnelPage";

export const metadata: Metadata = { title: "회원가입 단계 이탈 통계" };

// Prerendered frame only: the numbers are fetched in the browser with the admin's own session cookie.

export default function Page() {
  return <SignupFunnelPage />;
}
