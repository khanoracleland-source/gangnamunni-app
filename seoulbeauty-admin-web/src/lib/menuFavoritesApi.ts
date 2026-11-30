// Every request of the sidebar stars (CLAUDE.md rule 10: components do not call fetch themselves).
import { getJson, sendJson, type ApiResult, type WriteResult } from "./api";

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});

/** The starred pages of the signed-in admin, in the order they were starred (menu keys). */
export async function fetchMenuFavorites(signal?: AbortSignal): Promise<ApiResult<string[]>> {
  const res = await getJson("/v1/menu/favorites", signal);
  if (!res.ok) return res;
  const keys = obj(res.data).keys;
  return { ok: true, data: Array.isArray(keys) ? keys.filter((k): k is string => typeof k === "string") : [] };
}

/** Stars the page if it is not starred, removes the star if it is; the answer says which it is now. */
export async function toggleMenuFavorite(menuKey: string): Promise<WriteResult<{ favorite: boolean; menuKey: string }>> {
  const res = await sendJson("POST", "/v1/menu/favorites/toggle", { menuKey });
  if (!res.ok) return res;
  const d = obj(res.data);
  return { ok: true, data: { favorite: d.favorite === true, menuKey: typeof d.menuKey === "string" ? d.menuKey : menuKey } };
}
