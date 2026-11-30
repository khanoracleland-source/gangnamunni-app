import { getJson } from "./api";
import { clearCache } from "./cache";
import { BASE_PATH, LOGIN_OUT_URL, PHP_BASE_URL } from "./config";

export type SignInResult =
  | { ok: true }
  | { ok: false; reason: "invalid" | "role" | "unavailable" | "network" }
  | { ok: false; reason: "blocked"; retryAfter: number };

const HEADERS = { Accept: "application/json", "Content-Type": "application/json", "X-Requested-With": "admin-next" } as const;

/** Signs in with the panel's own session; on success the server has set the session cookie. */
export async function signIn(username: string, password: string): Promise<SignInResult> {
  try {
    const res = await fetch(`${BASE_PATH}/api/v1/auth/login`, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: HEADERS,
      body: JSON.stringify({ username, password }),
    });
    if (res.ok) {
      clearCache();
      return { ok: true };
    }
    if (res.status === 401 || res.status === 400) return { ok: false, reason: "invalid" };
    if (res.status === 403) return { ok: false, reason: "role" };
    if (res.status === 429) {
      const body = (await res.json().catch(() => null)) as { retryAfter?: unknown } | null;
      const fromHeader = Number(res.headers.get("Retry-After"));
      const wait = Number(body?.retryAfter) || fromHeader || 60;
      return { ok: false, reason: "blocked", retryAfter: wait > 0 ? wait : 60 };
    }
    return { ok: false, reason: res.status === 0 ? "network" : "unavailable" };
  } catch {
    return { ok: false, reason: "network" };
  }
}

/** Ends the panel's own session (the cookie is cleared by the server). A failure is not shown: the visitor leaves either way. */
export async function signOut(): Promise<void> {
  clearCache();
  try {
    await fetch(`${BASE_PATH}/api/v1/auth/logout`, { method: "POST", credentials: "same-origin", cache: "no-store", headers: HEADERS, body: "{}" });
  } catch {
    /* leaving anyway */
  }
}

/** Signs out, then opens the login page (a full page load, so no data of the old session stays on screen). */
export async function signOutAndLeave(): Promise<void> {
  await signOut();
  window.location.assign(LOGIN_OUT_URL);
}

/** Whether somebody is signed in already (this panel's session, or in the transition the PHP one). */
export async function isSignedIn(signal?: AbortSignal): Promise<boolean> {
  const res = await getJson("/v1/auth/session", signal);
  if (!res.ok) return false;
  return (res.data as { loggedIn?: unknown } | null)?.loggedIn === true;
}

/** Where to go after signing in: only an address of this panel or of the old admin on this site (never the login page itself, never another site). */
export function safeNext(raw: string | undefined): string {
  const home = `${BASE_PATH}/`;
  if (!raw) return home;
  if (raw.startsWith("//") || raw.includes("\\") || /[\u0000-\u001f]/.test(raw)) return home;
  if (raw.startsWith(`${BASE_PATH}/login`)) return home;
  if (raw.startsWith(`${BASE_PATH}/`) || raw.startsWith(PHP_BASE_URL)) return raw;
  return home;
}

export type ResetFail = "invalid" | "blocked" | "unavailable" | "network";
export type ResetFailure = { ok: false; reason: ResetFail | "code" | "ticket" | "password" };
export type ResetResult = { ok: true } | ResetFailure;

async function postReset(path: string, body: unknown): Promise<{ status: number; json: Record<string, unknown> | null }> {
  try {
    const res = await fetch(`${BASE_PATH}/api/v1/auth/reset/${path}`, { method: "POST", credentials: "same-origin", cache: "no-store", headers: HEADERS, body: JSON.stringify(body) });
    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    return { status: res.status, json: json && typeof json === "object" ? json : null };
  } catch {
    return { status: 0, json: null };
  }
}

function resetFailure(status: number, json: Record<string, unknown> | null): ResetFailure {
  if (status === 0) return { ok: false, reason: "network" };
  if (status === 429) return { ok: false, reason: "blocked" };
  const code = json?.error;
  if (status === 400) return { ok: false, reason: code === "invalid_code" ? "code" : code === "invalid_ticket" ? "ticket" : code === "invalid_password" ? "password" : "invalid" };
  return { ok: false, reason: "unavailable" };
}

/** Asks for a code to be mailed. The answer is the same whether or not the account exists. */
export async function resetRequest(username: string): Promise<ResetResult> {
  const r = await postReset("request", { username });
  return r.status === 200 ? { ok: true } : resetFailure(r.status, r.json);
}

/** Checks the code; on success the ticket for the new-password step. */
export async function resetVerify(username: string, code: string): Promise<{ ok: true; ticket: string } | ResetFailure> {
  const r = await postReset("verify", { username, code });
  const ticket = r.json?.ticket;
  if (r.status === 200 && typeof ticket === "string") return { ok: true, ticket };
  return resetFailure(r.status, r.json);
}

export async function resetConfirm(ticket: string, password: string): Promise<ResetResult> {
  const r = await postReset("confirm", { ticket, password });
  return r.status === 200 ? { ok: true } : resetFailure(r.status, r.json);
}
