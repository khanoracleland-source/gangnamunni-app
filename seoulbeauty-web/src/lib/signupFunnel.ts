import { trackEvent } from "./analytics";

/** Email sign-up funnel log (own DB, read by the admin statistics screen). Off unless NEXT_PUBLIC_SIGNUP_FUNNEL=1 (build-time).
 *  Anonymous: a random id kept in this browser, the step name, the platform. Never blocks or breaks the sign-up. */
export type SignupFunnelStep = "page_enter" | "code_send" | "code_entered" | "submit_click" | "account_created";

const ON = process.env.NEXT_PUBLIC_SIGNUP_FUNNEL === "1";
const KEY = "sb-vid";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function uuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = new Uint8Array(16);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) crypto.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

let memoryId: string | null = null;
function visitorId(): string {
  try {
    const v = localStorage.getItem(KEY);
    if (v && UUID_RE.test(v)) return v;
    const n = uuid();
    localStorage.setItem(KEY, n);
    return n;
  } catch {
    return (memoryId ??= uuid()); // storage blocked: one id for this page view
  }
}

const AMP: Partial<Record<SignupFunnelStep, "email" | "code" | "password">> = { code_send: "email", code_entered: "code", submit_click: "password" };

export function logSignupStep(step: SignupFunnelStep): void {
  try {
    const amp = AMP[step];
    if (amp) trackEvent("signup_step", { method: "email", step: amp });
    if (!ON || typeof window === "undefined") return;
    const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "/next";
    void fetch(`${base}/api/v1/analytics/signup-funnel`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
      body: JSON.stringify({ step, visitorId: visitorId(), platform: window.FlutterBridge ? "app" : "web" }),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    /* a log must never break the page */
  }
}
