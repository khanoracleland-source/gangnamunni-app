"use client";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { identifyMember, startAnalytics, trackPage } from "@/lib/analytics";
import { useMe } from "@/lib/me";

/** Starts analytics (when switched on), reports screen changes and tells the vendors who is signed in (hash only). */
export default function AnalyticsBridge() {
  const pathname = usePathname();
  const me = useMe();
  const uid = me.data ? (me.data.loggedIn ? (me.data.user?.id ?? "") : "") : undefined;
  useEffect(() => { startAnalytics(); }, []);
  useEffect(() => { if (uid !== undefined) void identifyMember(uid); }, [uid]);
  useEffect(() => { trackPage(pathname); }, [pathname]);
  return null;
}
