"use client";
/**
 * Product analytics: Google Analytics 4 + Amplitude, web layer only (the app's WebView runs this same code).
 *
 * Off by default. Both switches are build-time:
 *   NEXT_PUBLIC_ANALYTICS=1      master switch
 *   NEXT_PUBLIC_GA4_ID=G-XXXX    GA4 measurement id        (empty = GA4 stays off)
 *   NEXT_PUBLIC_AMPLITUDE_KEY=…  Amplitude project API key (empty = Amplitude stays off)
 *
 * Privacy rules kept here in one place:
 *  - the member is identified only by a SHA-256 of the account id, never by id, name, phone or e-mail;
 *  - pages are reported by path (no query string, it can carry return urls and tokens);
 *  - event parameters are primitives only, and keys that look personal are dropped;
 *  - no ad personalization, no Google signals, no IP in Amplitude.
 */

const ENABLED = process.env.NEXT_PUBLIC_ANALYTICS === "1";
const GA_ID = /^G-[A-Z0-9]{4,20}$/.test(process.env.NEXT_PUBLIC_GA4_ID ?? "") ? (process.env.NEXT_PUBLIC_GA4_ID as string) : "";
const AMP_KEY = /^[a-f0-9]{32}$/i.test(process.env.NEXT_PUBLIC_AMPLITUDE_KEY ?? "") ? (process.env.NEXT_PUBLIC_AMPLITUDE_KEY as string) : "";
const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "/next";

/**
 * Funnel events of the onboarding flow (sign-up → first price comparison → first booking confirmation).
 * One place for the names and the parameters each event may carry; callers are type-checked against it.
 */
export type SignupMethod = "kakao" | "google" | "apple" | "email";
type EventParams = {
  login: { method: SignupMethod };
  signup_method_click: { method: SignupMethod };
  signup_step: { method: SignupMethod; step: "email" | "code" | "password" | "terms" | "profile" };
  signup_complete: { method: SignupMethod };
  home_view: Record<string, never>;
  category_click: { category_id: number };
  procedure_list_view: { hospital_id: number };
  hospital_view: { hospital_id: number };
  booking_start: { hospital_id: number };
  booking_request: Record<string, never>;
  payment_start: Record<string, never>;
  payment_complete: Record<string, never>;
  booking_confirmed: Record<string, never>;
};
export type AnalyticsEvent = keyof EventParams;
type Params = Record<string, string | number | boolean>;
type AmpSdk = typeof import("@amplitude/analytics-browser");

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

export const analyticsOn = () => ENABLED && (GA_ID !== "" || AMP_KEY !== "");

let started = false;
let amp: Promise<AmpSdk | null> | null = null;
let lastUser: string | null | undefined;

const platform = () => (typeof window !== "undefined" && window.FlutterBridge ? "app" : "web");

/** Personal-looking keys never leave the device, whoever calls track(). */
const PERSONAL = /name|phone|mobile|email|mail|birth|addr|password|token/i;
function clean(p?: Params): Params {
  const out: Params = { platform: platform() };
  if (!p) return out;
  for (const [k, v] of Object.entries(p)) {
    if (PERSONAL.test(k)) continue;
    if (typeof v === "string") out[k] = v.slice(0, 100);
    else if (typeof v === "number" || typeof v === "boolean") out[k] = v;
  }
  return out;
}

/** gtag.js would send the full url (query string included: return urls, payment returns) and the full referrer on its own: give it clean ones. */
function loc(): Params {
  let ref = "";
  try { ref = document.referrer ? new URL(document.referrer).origin : ""; } catch { /* ignore */ }
  return { page_location: location.origin + location.pathname, page_referrer: ref };
}

/** Idempotent: loads the vendors the first time it is called with the switches on. */
export function startAnalytics(): void {
  if (started || typeof window === "undefined" || !analyticsOn()) return;
  started = true;
  if (GA_ID) {
    try {
      window.dataLayer = window.dataLayer || [];
      // gtag.js only understands the `arguments` object (not an array) on the data layer
      // eslint-disable-next-line prefer-rest-params
      window.gtag = function gtag() { (window.dataLayer as unknown[]).push(arguments); };
      window.gtag("js", new Date());
      window.gtag("config", GA_ID, { send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false, ...loc() });
      const s = document.createElement("script");
      s.async = true;
      s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA_ID)}`;
      document.head.appendChild(s);
    } catch { /* blocked: analytics must never break the app */ }
  }
  if (AMP_KEY) {
    amp = import("@amplitude/analytics-browser")
      .then((sdk) => {
        sdk.init(AMP_KEY, undefined, { autocapture: false, defaultTracking: false, trackingOptions: { ipAddress: false } });
        return sdk;
      })
      .catch(() => null);
  }
}

/** A screen was shown. `path` is the Next.js pathname (basePath excluded). */
export function trackPage(path: string): void {
  if (!started) return;
  const p = clean();
  try {
    if (GA_ID) window.gtag?.("event", "page_view", { page_path: BASE_PATH + path, ...loc(), page_location: `${location.origin}${BASE_PATH}${path}`, ...p });
    if (amp) void amp.then((s) => s?.track("page_view", { path, ...p }));
  } catch { /* ignore */ }
}

const METHOD_KEY = "sb-signup-method";
const METHODS: readonly string[] = ["kakao", "google", "apple", "email"];

/** The sign-up method picked on the sign-in screen. Social sign-in leaves the page and comes back, so it is kept for the completion event. */
export function signupMethod(): SignupMethod | undefined {
  try {
    const m = sessionStorage.getItem(METHOD_KEY);
    return m && METHODS.includes(m) ? (m as SignupMethod) : undefined;
  } catch { return undefined; }
}

export function trackEvent<E extends AnalyticsEvent>(name: E, params?: EventParams[E]): void {
  if (!started) return;
  if (name === "signup_method_click") {
    try { sessionStorage.setItem(METHOD_KEY, String((params as Params | undefined)?.method ?? "")); } catch { /* ignore */ }
  }
  const p = clean(params as Params | undefined);
  try {
    // beacon: login / signup_complete are followed at once by a full page load
    if (GA_ID) window.gtag?.("event", name, { ...loc(), ...p, transport_type: "beacon" });
    if (amp) void amp.then((s) => s?.track(name, p));
  } catch { /* ignore */ }
}

async function digest(id: string): Promise<string | null> {
  try {
    if (!globalThis.crypto?.subtle) return null;
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`sb:${id}`));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch { return null; }
}

/** `uid` = the account id (signed in) or "" (signed out). Only the hash is sent. */
export async function identifyMember(uid: string): Promise<void> {
  if (!started) return;
  const h = uid ? await digest(uid) : null;
  if (lastUser === h) return;
  const signedOutBefore = lastUser === undefined;
  lastUser = h;
  try {
    if (GA_ID) window.gtag?.("set", { user_id: h ?? undefined });
    if (amp) void amp.then((s) => { if (!s) return; if (h) s.setUserId(h); else if (!signedOutBefore) s.reset(); });
  } catch { /* ignore */ }
}

/** Once per browser session for `key` (a result page that can be reloaded must not count twice). Nothing is marked while analytics is off. */
export function trackOnce<E extends AnalyticsEvent>(key: string, name: E, params?: EventParams[E]): void {
  if (!started) return;
  try {
    const k = `sb-once-${key}`;
    if (sessionStorage.getItem(k)) return;
    sessionStorage.setItem(k, "1");
  } catch { /* storage blocked: count it */ }
  trackEvent(name, params);
}
