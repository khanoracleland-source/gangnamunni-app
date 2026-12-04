// Pure helpers of the fee / section screens. No DOM.

import type { PayMethod } from "./api";

/** 143 -> "1.43", 200 -> "2", 150 -> "1.5". */
export function bpToPercent(bp: number): string {
  const s = (bp / 100).toFixed(2);
  return s.replace(/\.?0+$/, "");
}

/** "1.43" -> 143. Plain percent with at most two decimals between 0 and 100; anything else is null. */
export function percentToBp(text: string): number | null {
  const m = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!m) return null;
  const bp = Number(m[1]) * 100 + (m[2] ? Number(m[2].padEnd(2, "0")) : 0);
  return bp <= 10000 ? bp : null;
}

/** The dictionary key of a payment method's name; an unrecorded method reads as unknown. */
export const methodKey = (m: PayMethod): "pay.method.card" | "pay.method.bank_transfer" | "pay.method.unknown" => (m === "card" ? "pay.method.card" : m === "bank_transfer" ? "pay.method.bank_transfer" : "pay.method.unknown");

/** "2026-11-23" plus n days (calendar days, no time zone). */
export function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(t.getUTCDate()).padStart(2, "0")}`;
}

/** Whole days from `a` to `b` (negative when `b` is earlier). */
export function daysBetween(a: string, b: string): number {
  const n = (iso: string): number => { const [y, m, d] = iso.split("-").map(Number); return Math.floor(Date.UTC(y, m - 1, d) / 86400000); };
  return n(b) - n(a);
}

export type FeeRow = { id: number; payMethod: PayMethod; rateBp: number; effectiveFrom: string; validUntil: string | null };
/**
 * One line of a method's period table. Entries that follow each other with the same rate are one period: it only ends when the rate changes.
 * `rateBp` null: the period after a confirmed end date, for which no rate has been entered yet. `confirmed` false: no rate entered, or in force past its confirmed end date.
 * `tailId`: the newest entry of the period when it has not started yet (the only one that can be removed); `extended`: removing it shortens the period instead of removing it.
 */
export type FeePeriod = { key: string; from: string; until: string | null; rateBp: number | null; status: "scheduled" | "active" | "ended"; confirmed: boolean; tailId: number | null; extended: boolean };

/** The periods of one payment method, newest first. A period ends the day before a different rate starts; the newest ends on its confirmed end date, or is open. */
export function feePeriods(items: FeeRow[], method: "card" | "bank_transfer", today: string, withEnd: boolean): FeePeriod[] {
  const mine = items.filter((r) => r.payMethod === method).sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? -1 : a.effectiveFrom > b.effectiveFrom ? 1 : a.id - b.id));
  const groups: FeeRow[][] = [];
  for (const r of mine) {
    const last = groups[groups.length - 1];
    if (last && last[0].rateBp === r.rateBp) last.push(r);
    else groups.push([r]);
  }
  const out: FeePeriod[] = groups.map((g, i) => {
    const first = g[0];
    const tail = g[g.length - 1];
    const next = groups[i + 1] ?? null;
    const status: FeePeriod["status"] = first.effectiveFrom > today ? "scheduled" : next && next[0].effectiveFrom <= today ? "ended" : "active";
    const lapsed = status === "active" && !next && tail.validUntil !== null && tail.validUntil < today;
    return {
      key: `r${first.id}`, from: first.effectiveFrom, until: next ? addDays(next[0].effectiveFrom, -1) : tail.validUntil, rateBp: first.rateBp, status, confirmed: !lapsed,
      tailId: tail.effectiveFrom > today ? tail.id : null, extended: g.length > 1,
    };
  }).reverse();
  const latest = mine[mine.length - 1];
  if (withEnd && latest && latest.validUntil) {
    out.unshift({ key: "next", from: addDays(latest.validUntil, 1), until: null, rateBp: null, status: "scheduled", confirmed: false, tailId: null, extended: false });
  }
  return out;
}
