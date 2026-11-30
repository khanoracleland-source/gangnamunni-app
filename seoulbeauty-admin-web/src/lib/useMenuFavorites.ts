"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchMenuFavorites, toggleMenuFavorite } from "./menuFavoritesApi";

export type MenuFavorites = {
  /** The starred menu keys in the order they were starred; null until they are known (no star is drawn before that). */
  keys: string[] | null;
  /** Keys whose change is on its way to the server. */
  pending: ReadonlySet<string>;
  /** The key whose last change the server did not take (it is back where it was), until the next try. */
  failed: string | null;
  /** Stars the page, or takes the star off; the sidebar moves it at once and puts it back if the server refuses. */
  toggle: (key: string) => void;
};

const none: ReadonlySet<string> = new Set();

/** The signed-in admin's starred sidebar pages. Nothing is asked of the server while `enabled` is false. */
export function useMenuFavorites(enabled: boolean): MenuFavorites {
  const [keys, setKeys] = useState<string[] | null>(null);
  const [pending, setPending] = useState<ReadonlySet<string>>(none);
  const [failed, setFailed] = useState<string | null>(null);
  // The latest keys and in-flight set for the click handler, which must not be rebuilt on every change.
  const latest = useRef<string[] | null>(null);
  const inFlight = useRef<Set<string>>(new Set());

  useEffect(() => { latest.current = keys; }, [keys]);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void fetchMenuFavorites(controller.signal).then((res) => {
      if (!controller.signal.aborted && res.ok) setKeys(res.data);
    });
    return () => controller.abort();
  }, [enabled]);

  // The message of a refused change goes away by itself after a while.
  useEffect(() => {
    if (failed === null) return;
    const timer = window.setTimeout(() => setFailed(null), 8000);
    return () => window.clearTimeout(timer);
  }, [failed]);

  const toggle = useCallback((key: string) => {
    const before = latest.current;
    if (before === null || inFlight.current.has(key)) return;
    const wasOn = before.includes(key);
    const apply = (on: boolean) => setKeys((cur) => {
      const list = cur ?? [];
      if (on) return list.includes(key) ? list : [...list, key];
      return list.filter((k) => k !== key);
    });
    inFlight.current.add(key);
    setPending(new Set(inFlight.current));
    setFailed(null);
    apply(!wasOn);
    void toggleMenuFavorite(key).then((res) => {
      if (res.ok) apply(res.data.favorite);
      else { apply(wasOn); setFailed(key); }
    }).finally(() => {
      inFlight.current.delete(key);
      setPending(new Set(inFlight.current));
    });
  }, []);

  return { keys: enabled ? keys : null, pending, failed, toggle };
}
