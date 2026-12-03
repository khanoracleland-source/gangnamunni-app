import { FEE_METHODS, FeeMethod, FeeRate, feeOf } from './payment-fees.logic';

/** A paid booking payment whose treatment is done and which has not been moved from A (held) to B (pending settlement) yet. */
export interface MoveCandidate { paymentId: number; hospitalId: number; payMethod: string; amount: number; refunded: number; points: number }

/** The row stored when a payment moves to B: the rate and fee are fixed at that moment and never change afterwards. */
export interface MoveRow {
  paymentId: number; hospitalId: number; movedOn: string; payMethod: FeeMethod; feeRateBp: number; rateConfirmed: boolean;
  paidAmount: number; feeAmount: number; pointsAmount: number; netAmount: number;
}
/** no_method: the payment's method was never recorded; no_rate: no rate row starts on or before the move day; nothing_paid: fully refunded. */
export type BlockReason = 'no_method' | 'no_rate' | 'nothing_paid';
export interface MovePlan { rows: MoveRow[]; blocked: { paymentId: number; reason: BlockReason }[] }

const isMethod = (m: string): m is FeeMethod => (FEE_METHODS as readonly string[]).includes(m);

/** The rate row in force on `day`: the latest start on or before it for that method; null when none. */
export function rateRowOn(rows: FeeRate[], method: FeeMethod, day: string): FeeRate | null {
  let best: FeeRate | null = null;
  for (const r of rows) if (r.payMethod === method && r.effectiveFrom <= day && (!best || r.effectiveFrom > best.effectiveFrom)) best = r;
  return best;
}

/** Inside the confirmed period of the row (no end date = always confirmed). */
export const isConfirmedOn = (row: FeeRate, day: string): boolean => !row.validUntil || day <= row.validUntil;

/** Paid by the customer after refunds, the fee on it (rate of the move day, rounded down) and what the hospital is due: paid - fee + points. */
export function netOf(c: MoveCandidate, rateBp: number): { paid: number; fee: number; points: number; net: number } {
  const paid = Math.max(0, c.amount - c.refunded);
  const fee = feeOf(paid, rateBp);
  const points = Math.max(0, c.points);
  return { paid, fee, points, net: paid - fee + points };
}

/** Plans the move of every candidate on `moveDay`. A payment that cannot be priced is blocked (and stays in A), never guessed. */
export function planMoves(candidates: MoveCandidate[], rates: FeeRate[], moveDay: string): MovePlan {
  const plan: MovePlan = { rows: [], blocked: [] };
  for (const c of candidates) {
    if (!isMethod(c.payMethod)) { plan.blocked.push({ paymentId: c.paymentId, reason: 'no_method' }); continue; }
    if (c.amount - c.refunded <= 0) { plan.blocked.push({ paymentId: c.paymentId, reason: 'nothing_paid' }); continue; }
    const row = rateRowOn(rates, c.payMethod, moveDay);
    if (!row) { plan.blocked.push({ paymentId: c.paymentId, reason: 'no_rate' }); continue; }
    const n = netOf(c, row.rateBp);
    plan.rows.push({
      paymentId: c.paymentId, hospitalId: c.hospitalId, movedOn: moveDay, payMethod: c.payMethod, feeRateBp: row.rateBp, rateConfirmed: isConfirmedOn(row, moveDay),
      paidAmount: n.paid, feeAmount: n.fee, pointsAmount: n.points, netAmount: n.net,
    });
  }
  return plan;
}

/** The day argument of the job: `--day=YYYY-MM-DD` (a real date) or nothing. */
export function parseDayArg(args: string[]): string | null | 'invalid' {
  const a = args.find((x) => x.startsWith('--day='));
  if (!a) return null;
  const v = a.slice(6);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`)) || new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) !== v) return 'invalid';
  return v;
}
