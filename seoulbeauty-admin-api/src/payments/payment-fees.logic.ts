import { addDays, seoulToday } from './payments.logic';

export const FEE_METHODS = ['card', 'bank_transfer'] as const;
export type FeeMethod = (typeof FEE_METHODS)[number];
/** Basis points of one percent: 143 = 1.43%. */
export const MAX_RATE_BP = 10000;
export const FIRST_RATE_FLOOR = '2020-01-01';
/** A rate may be dated at most this far ahead: a wrong date can then be corrected (a not-yet-in-force row can be deleted) or waited out quickly. */
export const MAX_DAYS_AHEAD = 90;

/** `validUntil`: the last day the rate is confirmed for (settlement switch only); null / missing = no end date. */
export interface FeeRate { payMethod: FeeMethod; rateBp: number; effectiveFrom: string; validUntil?: string | null }

/** Fee of one payment: the amount paid by card / transfer times the rate, rounded DOWN to a whole won (PHP uses the same rule). */
export const feeOf = (paid: number, rateBp: number): number => Math.floor((Math.max(0, paid) * Math.max(0, rateBp)) / 10000);

/** The rate in force on `day` (Seoul date): the latest row of that method with effective_from <= day; null when none. */
export function rateAt(rows: FeeRate[], method: FeeMethod, day: string): number | null {
  let best: FeeRate | null = null;
  for (const r of rows) if (r.payMethod === method && r.effectiveFrom <= day && (!best || r.effectiveFrom > best.effectiveFrom)) best = r;
  return best ? best.rateBp : null;
}

export const isRealDate = (v: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(v) && addDays(v, 0) === v && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

export type FeeBodyResult = { ok: true; plan: FeeRate } | { ok: false; errors: Record<string, string> };
const ALLOWED = ['payMethod', 'rateBp', 'effectiveFrom'];
/** A confirmed end date lies at most this many days after the start (a wrong year is caught). */
export const MAX_VALID_DAYS = 1100;

/** Strict body check: only the three fields, an integer rateBp 0..10000, a real calendar date. The "after the latest rate" rule needs the database (see the service). */
export function parseFeeBody(raw: unknown, today: string = seoulToday(), allowValidUntil = false): FeeBodyResult {
  const errors: Record<string, string> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, errors: { body: 'bad_format' } };
  const b = raw as Record<string, unknown>;
  for (const k of Object.keys(b)) if (!ALLOWED.includes(k) && !(allowValidUntil && k === 'validUntil')) errors[k] = 'unknown_field';
  const method = b.payMethod;
  if (typeof method !== 'string' || !(FEE_METHODS as readonly string[]).includes(method)) errors.payMethod = 'bad_value';
  const rb = b.rateBp;
  const bp = typeof rb === 'number' ? rb : typeof rb === 'string' && /^\d{1,5}$/.test(rb) ? Number(rb) : NaN;
  if (!Number.isInteger(bp) || bp < 0 || bp > MAX_RATE_BP) errors.rateBp = 'bad_value';
  const from = b.effectiveFrom;
  if (typeof from !== 'string' || !isRealDate(from)) errors.effectiveFrom = 'bad_format';
  else if (from < FIRST_RATE_FLOOR || from > addDays(today, MAX_DAYS_AHEAD)) errors.effectiveFrom = 'out_of_range';
  let validUntil: string | null | undefined;
  if (allowValidUntil && b.validUntil !== undefined && b.validUntil !== null && b.validUntil !== '') {
    const vu = b.validUntil;
    if (typeof vu !== 'string' || !isRealDate(vu)) errors.validUntil = 'bad_format';
    else if (typeof from === 'string' && !errors.effectiveFrom && (vu < from || vu > addDays(from, MAX_VALID_DAYS))) errors.validUntil = 'out_of_range';
    else validUntil = vu;
  }
  if (Object.keys(errors).length) return { ok: false, errors };
  const plan: FeeRate = { payMethod: method as FeeMethod, rateBp: bp, effectiveFrom: from as string };
  if (validUntil) plan.validUntil = validUntil;
  return { ok: true, plan };
}

/**
 * History rule: a new rate may not change what is already counted. If the method has a rate, the new one must start after the latest
 * start date AND from tomorrow on; the very first rate of a method may start on any allowed date (so existing payments are covered).
 */
export function orderError(latestFrom: string | null, effectiveFrom: string, today: string = seoulToday()): string | null {
  if (latestFrom === null) return null;
  if (effectiveFrom <= latestFrom) return 'not_after_latest';
  if (effectiveFrom <= today) return 'must_be_future';
  return null;
}

/** A fee rate id from the address: digits only, positive. */
export const parseRateId = (raw: unknown): number => (typeof raw === 'string' && /^[1-9]\d{0,17}$/.test(raw) ? Number(raw) : 0);
/** Only a rate that is not in force yet may be removed: what was ever used for a payment stays. */
export const removable = (effectiveFrom: string, today: string = seoulToday()): boolean => effectiveFrom > today;

// ───────── end of a confirmed period ─────────
export type ExpiryLevel = 'notice' | 'urgent' | 'expired';
export interface FeeExpiryAlert { payMethod: FeeMethod; rateBp: number; validUntil: string; daysLeft: number; level: ExpiryLevel }
export const DEFAULT_ALERT_DAYS: readonly number[] = [30, 14];

/** "30,14" -> [30, 14] (largest first); anything unusable -> the default. */
export function parseAlertDays(raw: string | undefined): number[] {
  const parts = (raw ?? '').split(',').map((x) => x.trim()).filter((x) => x !== '');
  const days = parts.map((x) => (/^\d{1,3}$/.test(x) ? Number(x) : NaN));
  if (!days.length || days.some((d) => !Number.isInteger(d) || d < 1)) return [...DEFAULT_ALERT_DAYS];
  return [...new Set(days)].sort((a, b) => b - a);
}

const dayNumber = (iso: string): number => { const [y, m, d] = iso.split('-').map(Number); return Math.floor(Date.UTC(y, m - 1, d) / 86400000); };

/**
 * Methods whose rate in force has a confirmed end date that is near (inside the widest window), or already passed, and for which no later rate has been entered
 * (a row starting on the day after the end date, or earlier, is the confirmation). The level is `urgent` inside the narrowest window.
 */
export function feeExpiryAlerts(rows: FeeRate[], today: string, windows: readonly number[] = DEFAULT_ALERT_DAYS): FeeExpiryAlert[] {
  const widest = Math.max(...windows);
  const narrowest = Math.min(...windows);
  const out: FeeExpiryAlert[] = [];
  for (const method of FEE_METHODS) {
    const mine = rows.filter((r) => r.payMethod === method);
    const current = mine.filter((r) => r.effectiveFrom <= today).sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? 1 : -1))[0];
    if (!current || !current.validUntil) continue;
    const covered = mine.some((r) => r.effectiveFrom > current.effectiveFrom && r.effectiveFrom <= addDays(current.validUntil as string, 1));
    if (covered) continue;
    const daysLeft = dayNumber(current.validUntil) - dayNumber(today);
    if (daysLeft > widest) continue;
    out.push({ payMethod: method, rateBp: current.rateBp, validUntil: current.validUntil, daysLeft, level: daysLeft < 0 ? 'expired' : daysLeft <= narrowest ? 'urgent' : 'notice' });
  }
  return out;
}
