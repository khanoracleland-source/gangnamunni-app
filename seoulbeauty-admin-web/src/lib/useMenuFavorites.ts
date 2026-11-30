"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchMenuFavorites, toggleMenuFavorite } from "./menuFavoritesApi";

export type MenuFavorites = {
  /** The starred menu keys in the order they were starred; null until they are known (no star is drawn before that). */
  keys: string[] | null;
  /** Keys whose change is on its way to the server. */
  pending: ReadonlySet<string>;
  /** Stars the page, or takes the star off; the sidebar moves it at once and puts it back if the server refuses. */
  toggle: (key: string) => void;
};

const none: ReadonlySet<string> = new Set();

/**
 * The signed-in admin's starred sidebar pages. Nothing is asked of the server while `enabled` is false.
 * `onFail` is told when the server did not take a change (the page is already back where it was) and gets a way to try the same change again.
 */
export function useMenuFavorites(enabled: boolean, onFail?: (key: string, retry: () => void) => void): MenuFavorites {
  const [keys, setKeys] = useState<string[] | null>(null);
  const [pending, setPending] = useState<ReadonlySet<string>>(none);
  // The latest keys and in-flight set for the click handler, which must not be rebuilt on every change.
  const latest = useRef<string[] | null>(null);
  const inFlight = useRef<Set<string>>(new Set());
  const failRef = useRef(onFail);

  useEffect(() => { latest.current = keys; failRef.current = onFail; }, [keys, onFail]);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void fetchMenuFavorites(controller.signal).then((res) => {
      if (!controller.signal.aborted && res.ok) setKeys(res.data);
    });
    return () => controller.abort();
  }, [enabled]);

  const toggleRef = useRef<((key: string) => void) | null>(null);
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
    apply(!wasOn);
    void toggleMenuFavorite(key).then((res) => {
      if (res.ok) apply(res.data.favorite);
      else { apply(wasOn); failRef.current?.(key, () => toggleRef.current?.(key)); }
    }).finally(() => {
      inFlight.current.delete(key);
      setPending(new Set(inFlight.current));
    });
  }, []);

  useEffect(() => { toggleRef.current = toggle; }, [toggle]);

  return { keys: enabled ? keys : null, pending, toggle };
}
