import { CACHE_ON } from "./config";

/**
 * Short-lived, in-memory cache for the few GET lists that rarely change (who is signed in, the treatment master, units,
 * hospital pick-lists). It lives in the page's memory only: a reload, a sign-out and a 401 all empty it, so one admin's
 * data can never show for another. Everything not listed in RULES goes straight to the server, as before — payments,
 * points, bookings, consultations and every per-record page stay uncached on purpose.
 */

type Fetched = { ok: true; data: unknown } | { ok: false; status: number };

/** Path (without the query) -> seconds a copy stays fresh. */
const RULES: Record<string, number> = {
  "/v1/me": 120,
  "/v1/map-config": 300,
  "/v1/treatments": 60,
  "/v1/treatment-units": 60,
  "/v1/category-board": 60,
  "/v1/hospitals/treatment-options": 60,
  "/v1/banners/hospitals": 60,
  "/v1/doctors/hospitals": 60,
  "/v1/moderation/hospitals": 60,
  "/v1/consultations/hospitals": 60,
  "/v1/moderation/community/categories": 60,
  // Side menu: the same three reads run on every page change (the shell mounts again with each page).
  "/v1/menu/favorites": 300,
  "/v1/alerts/unread": 20,
  "/v1/hospital-archive": 30,
};

const MAX_ENTRIES = 40;

const store = new Map<string, { at: number; data: unknown }>();
const inflight = new Map<string, Promise<Fetched>>();
/** Bumped by every clear: an answer that was requested before a write must not be stored after it. */
let generation = 0;

/** Drops every stored copy and every shared request. Called after any write, on sign-in/out and on a 401. */
export function clearCache(): void {
  generation += 1;
  store.clear();
  inflight.clear();
}

function ttlMs(path: string): number {
  if (!CACHE_ON) return 0;
  const q = path.indexOf("?");
  return (RULES[q < 0 ? path : path.slice(0, q)] ?? 0) * 1000;
}

/** The caller's own abort ends only its wait; the shared request carries on for the others. */
function waitFor(p: Promise<Fetched>, signal?: AbortSignal): Promise<Fetched> {
  if (!signal) return p;
  if (signal.aborted) return Promise.resolve({ ok: false, status: 0 });
  return new Promise<Fetched>((resolve) => {
    const onAbort = () => resolve({ ok: false, status: 0 });
    signal.addEventListener("abort", onAbort, { once: true });
    void p.then((res) => {
      signal.removeEventListener("abort", onAbort);
      resolve(res);
    });
  });
}

/**
 * Serves a fresh copy when there is one, joins a request already under way, or runs `load`. Paths without a rule (and
 * every path while the switch is off) call `load` directly with the caller's signal.
 */
export async function cachedGet(path: string, load: (signal?: AbortSignal) => Promise<Fetched>, signal?: AbortSignal): Promise<Fetched> {
  const ttl = ttlMs(path);
  if (ttl <= 0) return load(signal);

  const hit = store.get(path);
  if (hit && Date.now() - hit.at < ttl) return { ok: true, data: structuredClone(hit.data) };
  if (hit) store.delete(path);

  let shared = inflight.get(path);
  if (!shared) {
    const gen = generation;
    const request: Promise<Fetched> = load().then((res) => {
      if (res.ok && gen === generation) {
        if (store.size >= MAX_ENTRIES) store.delete(store.keys().next().value as string);
        store.set(path, { at: Date.now(), data: res.data });
      }
      return res;
    });
    shared = request;
    inflight.set(path, request);
    void request.finally(() => {
      if (inflight.get(path) === request) inflight.delete(path);
    });
  }
  const res = await waitFor(shared, signal);
  return res.ok ? { ok: true, data: structuredClone(res.data) } : res;
}

/** A `fetch` that changes data on the server (uploads and other multipart writes): the cache is emptied before and after it. */
export async function writeFetch(input: string, init: RequestInit): Promise<Response> {
  clearCache();
  try {
    return await fetch(input, init);
  } finally {
    clearCache();
  }
}
