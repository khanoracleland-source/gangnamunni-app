"use client";
import { useEffect, useLayoutEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";

/** Swipe between the four tab pages (and, on /community, between its three inner tabs first), and remember each tab's
    state for the session: the 병원 filters and the scroll position. Off unless NEXT_PUBLIC_SWIPE_NAV=1. */
/** Sent on window when a swipe happens on a page with its own tabs; the page switches tab and calls preventDefault(), or lets it fall through. */
export const SWIPE_TAB_EVENT = "sb-swipe-tab";
export const SWIPE_NAV = process.env.NEXT_PUBLIC_SWIPE_NAV === "1";

const PAGES = ["/", "/hospitals", "/community", "/mypage"] as const;
/** Pages with inner tabs in the URL (?tab=): swipe goes through them first. `before` / `after` say where the first / last tab leads
    (a page of PAGES is followed by its neighbour, "" = nowhere). The first tab has no ?tab= in its URL. */
const INNER: Record<string, { tabs: readonly string[]; keep: string; before: string | null; after: string | null }> = {
  "/community": { tabs: ["latest", "popular", "review"], keep: "region", before: null, after: null }, // null = the neighbouring tab page
  "/mypage/bookings": { tabs: ["active", "completed", "cancelled"], keep: "", before: "/mypage", after: "" },
};
/** Pages outside the tab bar that still swipe: swiping right goes here. The tab bar highlights that page's tab as well. */
const SWIPE_BACK: Record<string, string> = { "/mypage/notifications": "/" };
export const swipeBack = (pathname: string): string | undefined =>
  SWIPE_BACK[pathname] ?? (/^\/hospitals\/[^/]+$/.test(pathname) ? "/hospitals" : undefined); // hospital page → the 병원 list

const MIN_DX = 60; // px of horizontal travel
const AXIS_RATIO = 1.5; // horizontal must beat vertical by this factor
const MAX_MS = 700;
const EDGE = 24; // the iOS edge "back" gesture starts here: leave it alone

// ---- session memory (sessionStorage: gone when the app is closed) ----
const Q_KEY = "sb-hospitals-q";
const RESTORE_KEY = "sb-tab-restore";
/** Filters worth keeping. The search text (q) and a picked hospital (hid) are one-off and are not kept. */
const KEEP = ["category", "treatment", "tcat", "region", "dosage", "sort"];
const scrollKey = (pathname: string, tab: string | null) => `sb-tab-scroll:${pathname}${pathname === "/community" ? `:${tab ?? "latest"}` : ""}`;

const ss = {
  get: (k: string) => { try { return sessionStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { sessionStorage.setItem(k, v); } catch { /* ignore */ } },
  del: (k: string) => { try { sessionStorage.removeItem(k); } catch { /* ignore */ } },
};

/** Where a tab should open: 병원 reopens with the filters it had; the others are plain. Also asks the next page to restore its scroll. */
export function tabTarget(path: string): string {
  ss.set(RESTORE_KEY, "1");
  if (path === "/hospitals") {
    const q = ss.get(Q_KEY);
    if (q) return `/hospitals?${q}`;
  }
  return path;
}

/** The active tab was tapped again: forget its filters and scroll position (the page itself reloads clean). */
export function resetTab(path: string) {
  if (path === "/hospitals") ss.del(Q_KEY);
  ss.del(scrollKey(path, null));
  ss.del(RESTORE_KEY);
}

/** What the finger started on: text fields, dialogs and `data-no-swipe` block it; a horizontally scrolling strip blocks it
    only in the directions it can still scroll (at its edge the swipe changes the page). */
function inspectStart(start: EventTarget | null): { blocked: boolean; canLeft: boolean; canRight: boolean } {
  let canLeft = false, canRight = false; // can the content still move left / right (i.e. the finger drags left / right)
  let el = start instanceof Element ? start : null;
  while (el && el !== document.body) {
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return { blocked: true, canLeft, canRight };
    if (el instanceof HTMLElement) {
      if (el.dataset.noSwipe !== undefined || el.isContentEditable) return { blocked: true, canLeft, canRight };
      const role = el.getAttribute("role");
      if (role === "dialog" || role === "alertdialog") return { blocked: true, canLeft, canRight };
      if (el.scrollWidth > el.clientWidth + 1) {
        const ox = getComputedStyle(el).overflowX;
        if (ox === "auto" || ox === "scroll") {
          if (el.scrollLeft + el.clientWidth < el.scrollWidth - 1) canLeft = true;
          if (el.scrollLeft > 1) canRight = true;
        }
      }
    }
    el = el.parentElement;
  }
  return { blocked: false, canLeft, canRight };
}

export function useSwipeNav(pathname: string) {
  const router = useRouter();
  const sp = useSearchParams();
  const tabParam = sp.get("tab");
  const search = sp.toString();
  const isTab = (PAGES as readonly string[]).includes(pathname);

  // 1) arriving on a tab page: bring back its scroll position when we got here from the tab bar or a swipe
  // useLayoutEffect: the position is set before the first paint, so the page is never seen at the top for a frame or two first
  useLayoutEffect(() => {
    if (!SWIPE_NAV || !isTab || ss.get(RESTORE_KEY) !== "1") return;
    ss.del(RESTORE_KEY);
    const y = Number(ss.get(scrollKey(pathname, tabParam)));
    if (!(y > 0)) return;
    if (document.documentElement.scrollHeight - window.innerHeight >= y) window.scrollTo(0, y);
    // the list may still be loading (and the router scrolls to the top after the route changes): keep putting it back until it stays
    let raf = 0, stop = false;
    const t0 = Date.now();
    const cancel = () => { stop = true; };
    window.addEventListener("touchstart", cancel, { once: true, passive: true });
    const tick = () => {
      if (stop || Date.now() - t0 > 1500) return;
      if (document.documentElement.scrollHeight - window.innerHeight >= y) { window.scrollTo(0, y); if (Math.abs(window.scrollY - y) < 2 && Date.now() - t0 > 300) return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { stop = true; cancelAnimationFrame(raf); window.removeEventListener("touchstart", cancel); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // 2) remember the 병원 filters
  useEffect(() => {
    if (!SWIPE_NAV || pathname !== "/hospitals") return;
    const u = new URLSearchParams();
    for (const k of KEEP) { const v = new URLSearchParams(search).get(k); if (v) u.set(k, v); }
    const qs = u.toString();
    if (qs) ss.set(Q_KEY, qs); else ss.del(Q_KEY);
  }, [pathname, search]);

  // 3) remember the scroll position of the tab page (throttled)
  useEffect(() => {
    if (!SWIPE_NAV || !isTab) return;
    const key = scrollKey(pathname, tabParam);
    let t = 0;
    const save = () => { window.clearTimeout(t); t = window.setTimeout(() => ss.set(key, String(Math.round(window.scrollY))), 120); };
    window.addEventListener("scroll", save, { passive: true });
    return () => { window.clearTimeout(t); window.removeEventListener("scroll", save); };
  }, [pathname, tabParam, isTab]);

  // 5) the gesture
  useEffect(() => {
    const pageIdx = PAGES.indexOf(pathname as (typeof PAGES)[number]);
    const inner = INNER[pathname];
    const back = swipeBack(pathname);
    const ownTabs = pathname === "/booking"; // the page itself decides what a swipe does (SWIPE_TAB_EVENT)
    if (!SWIPE_NAV || (pageIdx < 0 && !inner && !back && !ownTabs)) return;

    let x0 = 0, y0 = 0, t0 = 0, ok = false, canLeft = false, canRight = false;
    const onStart = (e: TouchEvent) => {
      ok = false;
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      if (t.clientX < EDGE || t.clientX > window.innerWidth - EDGE) return;
      if (document.documentElement.hasAttribute("data-typing")) return;
      const s = inspectStart(e.target);
      if (s.blocked) return;
      canLeft = s.canLeft; canRight = s.canRight;
      x0 = t.clientX; y0 = t.clientY; t0 = Date.now(); ok = true;
    };
    const onEnd = (e: TouchEvent) => {
      if (!ok) return;
      ok = false;
      const t = e.changedTouches[0];
      const dx = t.clientX - x0, dy = t.clientY - y0;
      if (Math.abs(dx) < MIN_DX || Math.abs(dx) < Math.abs(dy) * AXIS_RATIO || Date.now() - t0 > MAX_MS) return;
      if ((dx < 0 && canLeft) || (dx > 0 && canRight)) return; // the strip under the finger took this drag
      if (window.getSelection()?.toString()) return;
      const step = dx < 0 ? 1 : -1; // finger moved left: next
      const go = (to: string) => { router.push(tabTarget(to)); };

      if (back || ownTabs) {
        // a page that owns inner tabs in component state (hospital page) takes the swipe first and says so with preventDefault
        const ev = new CustomEvent<{ step: number }>(SWIPE_TAB_EVENT, { detail: { step }, cancelable: true });
        window.dispatchEvent(ev);
        if (!ev.defaultPrevented && back && step < 0) go(back);
        return;
      }

      let edge: string | null | undefined; // where the inner tabs lead once they run out
      if (inner) {
        const cur = Math.max(inner.tabs.indexOf(tabParam ?? inner.tabs[0]), 0);
        const nextTab = cur + step;
        if (nextTab >= 0 && nextTab < inner.tabs.length) {
          const u = new URLSearchParams();
          if (nextTab > 0) u.set("tab", inner.tabs[nextTab]);
          if (inner.keep && sp.get(inner.keep)) u.set(inner.keep, sp.get(inner.keep) as string);
          const qs = u.toString();
          router.replace(`${pathname}${qs ? `?${qs}` : ""}`);
          return;
        }
        edge = step > 0 ? inner.after : inner.before;
        if (edge === "") return;
      }
      if (edge) { go(edge); return; }
      const to = pageIdx + step;
      if (to < 0 || to >= PAGES.length) return;
      go(PAGES[to]); // /community without ?tab always opens on 최신순; /hospitals reopens with its filters
    };
    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchend", onEnd, { passive: true });
    return () => { document.removeEventListener("touchstart", onStart); document.removeEventListener("touchend", onEnd); };
  }, [pathname, tabParam, sp, router]);
}
