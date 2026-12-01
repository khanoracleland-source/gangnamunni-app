import { CACHE_ON } from "./config";

/**
 * Short-lived, in-memory cache for the few GET lists that rarely change (who is signed in, the treatment master, units,
 * hospital pick-lists). It lives in the page's memory only: a reload, a sign-out and a 401 all empty it, so one admin's
 * data can never show for another. Everything not listed in RULES goes straight to the server, as before — payments,
 * points, bookings, consultations and every per-record page stay uncached on purpose.
 */

type Fetched = { ok: true; data: unknown } | { ok: false; status: number };

/**
 * Path (without the query) -> how long a copy is fresh, and for how much longer after that it may still be shown at once
 * while a new copy is fetched behind the scenes (stale-while-revalidate; 0 = never show an old copy).
 * Seconds. Only slow-changing master data gets a stale window; who is signed in and the badges never do.
 */
const RULES: Record<string, { fresh: number; stale: number }> = {
  "/v1/me": { fresh: 120, stale: 0 },
  "/v1/map-config": { fresh: 300, stale: 3600 },
  "/v1/treatments": { fresh: 60, stale: 600 },
  "/v1/treatment-units": { fresh: 60, stale: 600 },
  "/v1/category-board": { fresh: 60, stale: 600 },
  "/v1/hospitals/treatment-options": { fresh: 60, stale: 600 },
  "/v1/banners/hospitals": { fresh: 60, stale: 600 },
  "/v1/doctors/hospitals": { fresh: 60, stale: 600 },
  "/v1/moderation/hospitals": { fresh: 60, stale: 600 },
  "/v1/consultations/hospitals": { fresh: 60, stale: 600 },
  "/v1/moderation/community/categories": { fresh: 60, stale: 600 },
  // Lists a menu link warms up before the click (lib/prefetch.ts): a short window, never an old copy.
  "/v1/hospitals": { fresh: 30, stale: 0 },
  "/v1/members": { fresh: 30, stale: 0 },
  "/v1/members/summary": { fresh: 30, stale: 0 },
  "/v1/admins": { fresh: 30, stale: 0 },
  // Side menu: the same three reads run on every page change (the shell mounts again with each page).
  "/v1/menu/favorites": { fresh: 300, stale: 0 },
  "/v1/alerts/unread": { fresh: 20, stale: 0 },
  "/v1/hospital-archive": { fresh: 30, stale: 0 },
};

const MAX_ENTRIES = 40;

const store = new Map<string, { at: number; data: unknown }>();
/** Pages waiting to hear that a copy they were shown from the stale window has been replaced by a newer one. */
const listeners = new Map<string, Set<() => void>>();
const inflight = new Map<string, Promise<Fetched>>();
/** Bumped by every clear: an answer that was requested before a write must not be stored after it. */
let generation = 0;

/** Drops every stored copy and every shared request. Called after any write, on sign-in/out and on a 401. */
export function clearCache(): void {
  generation += 1;
  store.clear();
  inflight.clear();
}

function rule(path: string): { fresh: number; stale: number } | null {
  if (!CACHE_ON) return null;
  const q = path.indexOf("?");
  const r = RULES[q < 0 ? path : path.slice(0, q)];
  return r ? { fresh: r.fresh * 1000, stale: r.stale * 1000 } : null;
}

/** Calls `cb` when the copy kept for `path` was replaced by a different one in the background. Returns the way to stop listening. */
export function onRevalidated(path: string, cb: () => void): () => void {
  let set = listeners.get(path);
  if (!set) listeners.set(path, (set = new Set()));
  set.add(cb);
  return () => {
    set.delete(cb);
  };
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
  const r = rule(path);
  if (!r) return load(signal);

  const hit = store.get(path);
  const age = hit ? Date.now() - hit.at : Infinity;
  if (hit && age < r.fresh) return { ok: true, data: structuredClone(hit.data) };

  const gen = generation;
  const start = (): Promise<Fetched> => {
    const existing = inflight.get(path);
    if (existing) return existing;
    const request: Promise<Fetched> = load().then((res) => {
      if (res.ok && gen === generation) {
        const before = store.get(path);
        const changed = before !== undefined && JSON.stringify(before.data) !== JSON.stringify(res.data);
        if (!before && store.size >= MAX_ENTRIES) store.delete(store.keys().next().value as string);
        store.set(path, { at: Date.now(), data: res.data });
        if (changed) listeners.get(path)?.forEach((cb) => cb());
      }
      return res;
    });
    inflight.set(path, request);
    void request.finally(() => {
      if (inflight.get(path) === request) inflight.delete(path);
    });
    return request;
  };

  // An old copy inside the stale window is shown at once; the new one arrives behind it and tells the listeners if it differs.
  if (hit && age < r.fresh + r.stale) {
    void start();
    return { ok: true, data: structuredClone(hit.data) };
  }
  if (hit) store.delete(path);

  const res = await waitFor(start(), signal);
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
