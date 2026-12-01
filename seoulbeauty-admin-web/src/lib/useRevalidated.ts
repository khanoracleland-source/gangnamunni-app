import { useEffect } from "react";
import { onRevalidated } from "./cache";

/** Runs `cb` when the cached answer for `path` was replaced in the background, so a page that was drawn from an old copy can show the new one. */
export function useRevalidated(path: string, cb: () => void): void {
  useEffect(() => onRevalidated(path, cb), [path, cb]);
}
