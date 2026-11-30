// Points page: the shapes of the answers, the readers (all through getJson) and the pure rules of the lists. No DOM.
import { getJson, type ApiResult } from "./api";
import { formatNumber } from "./format";
import type { MessageKey } from "./i18n";

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

export const POINT_TYPES = ["earn", "use", "refund", "expire", "admin_add", "admin_sub", "earn_cancel", "admin"] as const;

export type PointEntry = {
  id: number;
  memberNo: number;
  memberId: string;
  type: string;
  direction: "in" | "out";
  amount: number;
  balance: number;
  reason: string;
  createdAt: string;
};
export type TopEntry = { memberNo: number; memberId: string; balance: number; txCount: number };
export type PointsPage<T> = { items: T[]; total: number; page: number; perPage: number; totalPages: number };

/** The text key of a ledger type; null for a type this screen does not know (the raw word is shown then). */
export const typeKey = (type: string): MessageKey | null => ((POINT_TYPES as readonly string[]).includes(type) ? (`pt.type.${type}` as MessageKey) : null);

/** "+3,000 P" for a credit, "-500 P" for a debit. */
export const signedAmount = (e: Pick<PointEntry, "direction" | "amount">): string => `${e.direction === "in" ? "+" : "-"}${formatNumber(Math.abs(e.amount))} P`;

/** The member as shown: the login id when there is one, else the member number. */
export const memberLabel = (memberId: string, memberNo: number): string => (memberId !== "" ? memberId : `#${memberNo}`);

function entry(v: unknown): PointEntry {
  const r = obj(v);
  return {
    id: num(r.id), memberNo: num(r.memberNo), memberId: str(r.memberId), type: str(r.type), direction: r.direction === "out" ? "out" : "in",
    amount: num(r.amount), balance: num(r.balance), reason: str(r.reason), createdAt: str(r.createdAt),
  };
}

/** One page of the ledger, newest first. */
export async function fetchPointsLedger(page: number, signal?: AbortSignal): Promise<ApiResult<PointsPage<PointEntry>>> {
  const res = await getJson(`/v1/points/ledger?page=${page}`, signal);
  if (!res.ok) return res;
  const d = obj(res.data);
  const perPage = Math.max(1, num(d.perPage));
  const total = num(d.total);
  return { ok: true, data: { items: list(d.items).map(entry), total, page: Math.max(1, num(d.page)), perPage, totalPages: Math.max(1, Math.ceil(total / perPage)) } };
}

/** The members with the highest balance. */
export async function fetchPointsTop(signal?: AbortSignal): Promise<ApiResult<TopEntry[]>> {
  const res = await getJson("/v1/points/top", signal);
  if (!res.ok) return res;
  return { ok: true, data: list(obj(res.data).items).map((v) => { const r = obj(v); return { memberNo: num(r.memberNo), memberId: str(r.memberId), balance: num(r.balance), txCount: num(r.txCount) }; }) };
}
