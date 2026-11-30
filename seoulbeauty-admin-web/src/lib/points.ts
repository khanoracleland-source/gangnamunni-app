// Points page: the shapes of the answers, the readers (all through getJson) and the pure rules of the lists. No DOM.
import { getJson, sendJson, type ApiResult, type WriteFailure, type WriteResult } from "./api";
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

// ---- manual adjustments (who changed whose points, and why) -------------------------------------------------------

export type GrantEntry = {
  id: number;
  adminId: number;
  adminUsername: string;
  memberNo: number;
  memberId: string;
  direction: "add" | "sub";
  amount: number;
  reason: string;
  balanceBefore: number;
  balanceAfter: number;
  createdAt: string;
};

/** One page of the journal of manual changes, newest first; `member` (a login id or a member number) narrows it to one member. */
export async function fetchPointsGrants(page: number, member: string, signal?: AbortSignal): Promise<ApiResult<PointsPage<GrantEntry>>> {
  const filter = member.trim() === "" ? "" : `&member=${encodeURIComponent(member.trim())}`;
  const res = await getJson(`/v1/points/grants?page=${page}${filter}`, signal);
  if (!res.ok) return res;
  const d = obj(res.data);
  const perPage = Math.max(1, num(d.perPage));
  const total = num(d.total);
  const items = list(d.items).map((v): GrantEntry => {
    const r = obj(v);
    return {
      id: num(r.id), adminId: num(r.adminId), adminUsername: str(r.adminUsername), memberNo: num(r.memberNo), memberId: str(r.memberId),
      direction: r.direction === "sub" ? "sub" : "add", amount: num(r.amount), reason: str(r.reason), balanceBefore: num(r.balanceBefore), balanceAfter: num(r.balanceAfter), createdAt: str(r.createdAt),
    };
  });
  return { ok: true, data: { items, total, page: Math.max(1, num(d.page)), perPage, totalPages: Math.max(1, Math.ceil(total / perPage)) } };
}

export const REASON_MIN = 2;
export const REASON_MAX = 200;
export const AMOUNT_MAX = 10_000_000;
export const MEMBER_MAX = 30;

export type GrantInput = { member: string; direction: "add" | "sub"; amount: number; reason: string };
export type GrantDone = { balance: number; pointId: number };

/** Adds points to or takes points from one member. The reason is required; the server journals who did it. */
export async function grantPoints(input: GrantInput): Promise<WriteResult<GrantDone>> {
  const res = await sendJson("POST", "/v1/points/grant", input);
  if (!res.ok) return res;
  return { ok: true, data: { balance: num(res.data.balance), pointId: num(res.data.pointId) } };
}

/** Length in characters (one Hangul syllable or emoji counts once), the way the server counts it. */
export const reasonLength = (v: string): number => [...v.trim()].length;
/** A line break would be refused by the server; it is turned into a space. */
export const normalizeReason = (v: string): string => v.replace(/\s*[\r\n]+\s*/g, " ").trim();

/** The amount as typed (digits, commas allowed) -> a whole number from 1 to AMOUNT_MAX, else null. */
export function parseAmount(v: string): number | null {
  const s = v.trim().replace(/,/g, "");
  if (!/^\d{1,8}$/.test(s)) return null;
  const n = Number(s);
  return n >= 1 && n <= AMOUNT_MAX ? n : null;
}

/** What is wrong with the form, as a text key; null when it can be sent. */
export function grantFormError(f: { member: string; amount: string; reason: string }): MessageKey | null {
  const member = f.member.trim();
  if (member === "") return "pt.err.member";
  if ([...member].length > MEMBER_MAX) return "pt.err.member.bad";
  if (parseAmount(f.amount) === null) return "pt.err.amount";
  const n = reasonLength(normalizeReason(f.reason));
  if (n === 0) return "pt.err.reason.required";
  if (n < REASON_MIN) return "pt.err.reason.short";
  if (n > REASON_MAX) return "pt.err.reason.long";
  return null;
}

/** The text for a refused grant. */
export function grantErrorKey(res: WriteFailure): { key: MessageKey; params?: Record<string, string | number> } {
  if (res.status === 0) return { key: "pt.w.network" };
  if (res.status === 401 || res.status === 403) return { key: "pt.w.forbidden" };
  if (res.status === 404) return { key: "pt.w.off" };
  if (res.status === 422) return { key: "pt.w.member_not_found" };
  if (res.status === 409) {
    if (res.error === "insufficient") return { key: "pt.w.insufficient", params: { balance: formatNumber(res.balance ?? 0) } };
    if (res.error === "balance_too_large") return { key: "pt.w.too_large" };
    return { key: "pt.w.generic" };
  }
  if (res.status === 400) {
    if (res.fields.reason === "required") return { key: "pt.err.reason.required" };
    if (res.fields.reason) return { key: "pt.err.reason.bad" };
    if (res.fields.amount) return { key: "pt.err.amount" };
    if (res.fields.member) return { key: "pt.err.member.bad" };
  }
  if (res.status === 503) return { key: res.error === "busy" ? "pt.w.busy" : "pt.w.unavailable" };
  return { key: "pt.w.generic" };
}

// ───────── Settings ─────────

export const BASIC_SWITCHES = ["enabled", "signup_enabled", "review_enabled", "booking_enabled"] as const;
export const BASIC_NUMBERS = ["signup_point", "review_default_point", "expire_days"] as const;
export const V2_SWITCHES = ["v2_policy_enabled", "v2_expire_job_enabled", "v2_point_use_enabled", "v2_progress_enabled", "v2_first_review_enabled"] as const;
/** The v2 numbers in the groups the form shows them in. */
export const V2_GROUPS = [
  { id: "review", keys: ["v2_expire_days", "v2_monthly_cap", "v2_review_photo_point", "v2_review_receipt_point", "v2_review_first_point", "v2_first_yearly_cap"] },
  { id: "progress", keys: ["v2_progress_procedure_point", "v2_progress_surgery_point", "v2_progress_procedure_entries", "v2_progress_surgery_entries", "v2_progress_resubmit_days"] },
  { id: "pay", keys: ["v2_pay_tier1_under", "v2_pay_tier1_point", "v2_pay_tier2_under", "v2_pay_tier2_point", "v2_pay_tier3_point", "v2_point_use_min_pay", "v2_hold_ttl_minutes"] },
] as const;
export const V2_NUMBERS: string[] = V2_GROUPS.flatMap((g) => [...g.keys]);
/** Switches the server keeps off until the point lots are rebuilt. */
export const LOTS_SWITCHES = ["v2_expire_job_enabled", "v2_point_use_enabled"];
export const HOLIDAYS_MAX = 100;
const SETTING_MAX = 100_000_000;

export type PointSettings = {
  v2Schema: boolean;
  lotsReady: boolean;
  basic: Record<string, number | boolean>;
  v2: Record<string, number | boolean | string>;
};

function settingsOf(raw: unknown): PointSettings {
  const o = obj(raw);
  return { v2Schema: o.v2Schema === true, lotsReady: o.lotsReady === true, basic: obj(o.basic) as PointSettings["basic"], v2: obj(o.v2) as PointSettings["v2"] };
}

export async function fetchPointsSettings(signal?: AbortSignal): Promise<ApiResult<PointSettings>> {
  const res = await getJson("/v1/points/settings", signal);
  return res.ok ? { ok: true, data: settingsOf(res.data) } : res;
}

export async function savePointsSettings(scope: "basic" | "v2", body: Record<string, unknown>): Promise<WriteResult<PointSettings>> {
  const res = await sendJson("POST", scope === "basic" ? "/v1/points/settings" : "/v1/points/settings/v2", body);
  return res.ok ? { ok: true, data: settingsOf(res.data) } : res;
}

/** A whole number from 0 to 100,000,000 typed as digits. */
export const wholeValid = (s: string): boolean => /^\d{1,9}$/.test(s.trim()) && Number(s.trim()) <= SETTING_MAX;
/** 0 to 100 with at most one decimal. */
export const percentValid = (s: string): boolean => /^\d{1,3}(\.\d)?$/.test(s.trim()) && Number(s.trim()) <= 100;
export const holidaysValid = (s: string): boolean => {
  if (s.length > HOLIDAYS_MAX) return false;
  return s.split(",").map((d) => d.trim()).filter((d) => d !== "").every((d) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
    const t = new Date(`${d}T00:00:00Z`);
    return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
  });
};

export function settingsErrorKey(res: WriteFailure): MessageKey {
  if (res.status === 409 && res.error === "v2_not_ready") return "pt.set.err.notReady";
  if (res.status === 400) return "pt.set.err.invalid";
  if (res.status === 503) return "pt.set.err.busy";
  if (res.status === 403 || res.status === 404) return "pt.set.err.off";
  return "pt.set.err.generic";
}
