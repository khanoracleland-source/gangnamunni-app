import type { Metadata } from "next";
import LoginPage from "@/components/LoginPage";
import { safeNext } from "@/lib/auth";

export const metadata: Metadata = { title: "로그인 | 서울미녀 관리자" };

// Rendered per request (never stored by a shared cache), like the other pages.
export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string | string[]; out?: string | string[]; from?: string | string[] }> }) {
  const q = await searchParams;
  const next = safeNext(typeof q.next === "string" ? q.next : undefined);
  // ?out=1: the visitor has just signed out, so the page must not send them straight back in.
  // ?from=php: the old admin sent the visitor here because it could not take the session over, so going straight back would loop.
  return <LoginPage next={next} justSignedOut={q.out === "1"} skipAuto={q.out === "1" || q.from === "php"} />;
}
