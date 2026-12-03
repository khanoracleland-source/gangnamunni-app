// Settlement (정산): money held (A), still due to hospitals (B) and transferred (C). Reads and writes of /v1/settlement, plus the pure helpers of the screens.
import { getJson, sendJson, type ApiResult, type WriteResult } from "./api";
import { formatNumber } from "./format";

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v !== null && typeof v === "object" ? (v as Json) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown): number => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : 0;
};
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const strOrNull = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

export type Overview = {
  held: { payments: number; amount: number; hospitals: number };
  pending: { unsettled: number; hospitals: number };
  transferred: { total: number; hospitals: number };
  truncated: boolean;
};

export type HeldSort = "treatment_time" | "paid_at" | "amount" | "hospital";
export type Dir = "asc" | "desc";
export type HeldQuery = { hospitalId: number; sort: HeldSort; dir: Dir; page: number };
export type HeldItem = {
  id: number; bookingId: number; hospitalId: number; hospitalName: string; patientName: string; treatmentName: string; payMethod: string; amount: number; paidAt: string;
  visitDate: string; visitTime: string; completed: boolean; blocked: "no_method" | null;
};
export type HeldHospital = { hospitalId: number; hospitalName: string; payments: number; amount: number; nextVisit: string | null };
export type HeldList = { sort: HeldSort; dir: Dir; items: HeldItem[]; total: number; amount: number; page: number; perPage: number; totalPages: number; hospitals: HeldHospital[]; hospitalsTruncated: boolean };

export type PendingFilter = "balance" | "all";
export type PendingSort = "unsettled" | "name" | "last_counted";
export type PendingQuery = { hospitalId: number; from: string; to: string; filter: PendingFilter; sort: PendingSort; dir: Dir };
export type SettleStatus = "unsettled" | "partly_settled" | "fully_settled";
export type PendingRow = { hospitalId: number; hospitalName: string; paid: number; fee: number; net: number; transferred: number; unsettled: number; status: SettleStatus; lastCountedOn: string | null; payments: number; unconfirmed: number };
export type PendingTotals = { paid: number; fee: number; net: number; transferred: number; unsettled: number; payments: number; unconfirmed: number; hospitals: number };
export type PendingList = { totals: PendingTotals; counts: { withBalance: number; all: number }; hospitals: PendingRow[]; truncated: boolean };

export type TransferredSort = "total" | "name" | "last";
export type TransferredQuery = { hospitalId: number; from: string; to: string; sort: TransferredSort; dir: Dir };
export type TransferredRow = { hospitalId: number; hospitalName: string; total: number; transfers: number; lastTransferOn: string | null };
export type TransferredList = { from: string | null; to: string | null; total: number; hospitalsCount: number; hospitals: TransferredRow[]; truncated: boolean; allTime: { total: number; hospitalsCount: number; truncated: boolean } };

export type EntriesQuery = { hospitalId: number; from: string; to: string; page: number };
export type EntryItem = { id: number; hospitalId: number; hospitalName: string; kind: "transfer" | "reversal"; amount: number; transferredOn: string; memo: string; reversalOf: number | null; reversed: boolean; reversible: boolean; createdByName: string; createdAt: string };
export type EntryList = { items: EntryItem[]; page: number; perPage: number; hasMore: boolean };

/** `from`/`to` go together or not at all (the server refuses one without the other). */
function params(entries: [string, string | number | null][]): string {
  const p = new URLSearchParams();
  for (const [k, v] of entries) if (v !== null && v !== "" && v !== 0) p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
}
const rangeParams = (from: string, to: string): [string, string][] => (from && to ? [["from", from], ["to", to]] : []);

export async function fetchOverview(signal?: AbortSignal): Promise<ApiResult<Overview>> {
  const res = await getJson("/v1/settlement/overview", signal);
  if (!res.ok) return res;
  const d = obj(res.data);
  const held = obj(d.held), pending = obj(d.pending), transferred = obj(d.transferred);
  return {
    ok: true,
    data: {
      held: { payments: num(held.payments), amount: num(held.amount), hospitals: num(held.hospitals) },
      pending: { unsettled: num(pending.unsettled), hospitals: num(pending.hospitals) },
      transferred: { total: num(transferred.total), hospitals: num(transferred.hospitals) },
      truncated: d.truncated === true,
    },
  };
}

export async function fetchHeld(q: HeldQuery, signal?: AbortSignal): Promise<ApiResult<HeldList>> {
  const res = await getJson(`/v1/settlement/held${params([["hospital_id", q.hospitalId], ["sort", q.sort], ["dir", q.dir], ["page", q.page]])}`, signal);
  if (!res.ok) return res;
  const d = obj(res.data);
  return {
    ok: true,
    data: {
      sort: (["paid_at", "amount", "hospital"] as const).find((x) => x === d.sort) ?? "treatment_time", dir: d.dir === "desc" ? "desc" : "asc",
      items: list(d.items).map((r) => {
        const i = obj(r);
        return {
          id: num(i.id), bookingId: num(i.bookingId), hospitalId: num(i.hospitalId), hospitalName: str(i.hospitalName), patientName: str(i.patientName), treatmentName: str(i.treatmentName),
          payMethod: str(i.payMethod), amount: num(i.amount), paidAt: str(i.paidAt), visitDate: str(i.visitDate), visitTime: str(i.visitTime), completed: i.completed === true,
          blocked: i.blocked === "no_method" ? "no_method" : null,
        };
      }),
      total: num(d.total), amount: num(d.amount), page: num(d.page) || 1, perPage: num(d.perPage) || 20, totalPages: num(d.totalPages) || 1,
      hospitals: list(d.hospitals).map((r) => {
        const h = obj(r);
        return { hospitalId: num(h.hospitalId), hospitalName: str(h.hospitalName), payments: num(h.payments), amount: num(h.amount), nextVisit: strOrNull(h.nextVisit) };
      }),
      hospitalsTruncated: d.hospitalsTruncated === true,
    },
  };
}

export async function fetchPending(q: PendingQuery, signal?: AbortSignal): Promise<ApiResult<PendingList>> {
  const res = await getJson(`/v1/settlement/pending${params([["hospital_id", q.hospitalId], ...rangeParams(q.from, q.to), ["filter", q.filter], ["sort", q.sort], ["dir", q.dir]])}`, signal);
  if (!res.ok) return res;
  const d = obj(res.data);
  const t = obj(d.totals), c = obj(d.counts);
  return {
    ok: true,
    data: {
      totals: { paid: num(t.paid), fee: num(t.fee), net: num(t.net), transferred: num(t.transferred), unsettled: num(t.unsettled), payments: num(t.payments), unconfirmed: num(t.unconfirmed), hospitals: num(t.hospitals) },
      counts: { withBalance: num(c.withBalance), all: num(c.all) },
      hospitals: list(d.hospitals).map((r) => {
        const h = obj(r);
        const status = str(h.status);
        return {
          hospitalId: num(h.hospitalId), hospitalName: str(h.hospitalName), paid: num(h.paid), fee: num(h.fee), net: num(h.net), transferred: num(h.transferred), unsettled: num(h.unsettled),
          status: (status === "partly_settled" || status === "fully_settled" ? status : "unsettled") as SettleStatus, lastCountedOn: strOrNull(h.lastCountedOn), payments: num(h.payments), unconfirmed: num(h.unconfirmed),
        };
      }),
      truncated: d.truncated === true,
    },
  };
}

export async function fetchTransferred(q: TransferredQuery, signal?: AbortSignal): Promise<ApiResult<TransferredList>> {
  const res = await getJson(`/v1/settlement/transferred${params([["hospital_id", q.hospitalId], ...rangeParams(q.from, q.to), ["sort", q.sort], ["dir", q.dir]])}`, signal);
  if (!res.ok) return res;
  const d = obj(res.data);
  const a = obj(d.allTime);
  return {
    ok: true,
    data: {
      from: strOrNull(d.from), to: strOrNull(d.to), total: num(d.total), hospitalsCount: num(d.hospitalsCount), truncated: d.truncated === true,
      hospitals: list(d.hospitals).map((r) => {
        const h = obj(r);
        return { hospitalId: num(h.hospitalId), hospitalName: str(h.hospitalName), total: num(h.total), transfers: num(h.transfers), lastTransferOn: strOrNull(h.lastTransferOn) };
      }),
      allTime: { total: num(a.total), hospitalsCount: num(a.hospitalsCount), truncated: a.truncated === true },
    },
  };
}

export async function fetchEntries(q: EntriesQuery, signal?: AbortSignal): Promise<ApiResult<EntryList>> {
  const res = await getJson(`/v1/settlement/transfers${params([["hospital_id", q.hospitalId], ...rangeParams(q.from, q.to), ["page", q.page]])}`, signal);
  if (!res.ok) return res;
  const d = obj(res.data);
  return {
    ok: true,
    data: {
      items: list(d.items).map((r) => {
        const e = obj(r);
        return {
          id: num(e.id), hospitalId: num(e.hospitalId), hospitalName: str(e.hospitalName), kind: e.kind === "reversal" ? "reversal" : "transfer", amount: num(e.amount), transferredOn: str(e.transferredOn),
          memo: str(e.memo), reversalOf: e.reversalOf === null || e.reversalOf === undefined ? null : num(e.reversalOf), reversed: e.reversed === true, reversible: e.reversible === true,
          createdByName: str(e.createdByName), createdAt: str(e.createdAt),
        };
      }),
      page: num(d.page) || 1, perPage: num(d.perPage) || 20, hasMore: d.hasMore === true,
    },
  };
}

export type TransferInput = { hospitalId: number; amount: number; transferredOn: string; memo: string; requestId: string };
/** B -> C (super admin). 422 `amount: exceeds_unsettled` carries the amount still due in `unsettled`. */
export async function recordTransfer(input: TransferInput): Promise<WriteResult<{ id: number; unsettled: number; replay: boolean }>> {
  const res = await sendJson("POST", "/v1/settlement/transfers", input);
  if (!res.ok) return res;
  return { ok: true, data: { id: num(res.data.id), unsettled: num(res.data.unsettled), replay: res.data.replay === true } };
}
export async function reverseTransfer(id: number, reason: string, requestId: string): Promise<WriteResult<{ id: number; unsettled: number; replay: boolean }>> {
  const res = await sendJson("POST", `/v1/settlement/transfers/${encodeURIComponent(String(id))}/reverse`, { reason, requestId });
  if (!res.ok) return res;
  return { ok: true, data: { id: num(res.data.id), unsettled: num(res.data.unsettled), replay: res.data.replay === true } };
}

export type Stage = "held" | "pending" | "transferred";
export const STAGES: readonly Stage[] = ["held", "pending", "transferred"];
export const parseStage = (v: string | null): Stage => (v === "pending" || v === "transferred" ? v : "held");

/** 1234000 -> "1,234,000". */
export const won = (n: number): string => formatNumber(n);
/** "2026-12-15 16:00:00" -> "12-15 16:00"; anything else -> "—". */
export function monthDayTime(v: string): string {
  const m = /^\d{4}-(\d{2}-\d{2})[ T](\d{2}:\d{2})/.exec(v);
  return m ? `${m[1]} ${m[2]}` : "—";
}
/** The visit as "2026-12-15 16:00"; "—" when there is no date. */
export const visitText = (date: string, time: string): string => (date ? (time ? `${date} ${time}` : date) : "—");

const pad2 = (n: number): string => String(n).padStart(2, "0");
const ymd = (d: Date): string => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
/** First and last day of the month `offset` months from now (0 = this month, -1 = last month), as "YYYY-MM-DD". */
export function monthRange(offset: 0 | -1, now: Date = new Date()): { from: string; to: string } {
  const first = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const last = new Date(now.getFullYear(), now.getMonth() + offset + 1, 0);
  return { from: ymd(first), to: ymd(last) };
}
/** "2026-12-15" -> "12-15 23:50": the moment a held payment moves to B; "—" when there is no date. */
export function moveAt(visitDate: string): string {
  const m = /^\d{4}-(\d{2}-\d{2})/.exec(visitDate);
  return m ? `${m[1]} 23:50` : "—";
}
