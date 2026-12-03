import { isRealDate } from './payment-fees.logic';
import { addDays } from './payments.logic';
import { REQUEST_ID_RE } from './payments.refund.logic';

/** One transfer is at most this many won (a mistyped extra digit is refused before it reaches the balance check). */
export const MAX_TRANSFER_AMOUNT = 9_999_999_999;
export const MEMO_MAX = 255;
export const REASON_MAX = 200;
/** A transfer may be dated up to this many days back (a late entry), never in the future. */
export const MAX_BACKDATE_DAYS = 366;

const stripControl = (v: string): string => v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
const asInt = (v: unknown): number => (typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,12}$/.test(v) ? Number(v) : NaN);

export interface TransferBody { hospitalId: number; amount: number; transferredOn: string; memo: string; requestId: string }
export type TransferParse = { ok: true; body: TransferBody } | { ok: false; errors: Record<string, string> };
const TRANSFER_FIELDS = ['hospitalId', 'amount', 'transferredOn', 'memo', 'requestId'];

/** Strict body of a recorded transfer: only these fields; a whole positive amount; a real date that is not in the future. */
export function parseTransferBody(raw: unknown, today: string): TransferParse {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, errors: { body: 'bad_format' } };
  const b = raw as Record<string, unknown>;
  const errors: Record<string, string> = {};
  for (const k of Object.keys(b)) if (!TRANSFER_FIELDS.includes(k)) errors[k] = 'unknown_field';
  const hospitalId = asInt(b.hospitalId);
  if (!Number.isInteger(hospitalId) || hospitalId < 1) errors.hospitalId = 'invalid';
  const amount = asInt(b.amount);
  if (!Number.isInteger(amount) || amount < 1 || amount > MAX_TRANSFER_AMOUNT) errors.amount = 'invalid';
  const on = b.transferredOn;
  if (typeof on !== 'string' || !isRealDate(on)) errors.transferredOn = 'bad_format';
  else if (on > today || on < addDays(today, -MAX_BACKDATE_DAYS)) errors.transferredOn = 'out_of_range';
  let memo = '';
  if (b.memo !== undefined && b.memo !== null) {
    if (typeof b.memo !== 'string') errors.memo = 'invalid';
    else { memo = stripControl(b.memo); if (memo.length > MEMO_MAX) errors.memo = 'too_long'; }
  }
  const requestId = typeof b.requestId === 'string' ? b.requestId : '';
  if (!REQUEST_ID_RE.test(requestId)) errors.requestId = 'invalid';
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, body: { hospitalId, amount, transferredOn: on as string, memo, requestId } };
}

export type ReverseParse = { ok: true; reason: string; requestId: string } | { ok: false; errors: Record<string, string> };
/** Strict body of a reversal: a reason (required) and the id of this attempt. */
export function parseReverseBody(raw: unknown): ReverseParse {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, errors: { body: 'bad_format' } };
  const b = raw as Record<string, unknown>;
  const errors: Record<string, string> = {};
  for (const k of Object.keys(b)) if (!['reason', 'requestId'].includes(k)) errors[k] = 'unknown_field';
  const reason = typeof b.reason === 'string' ? stripControl(b.reason) : '';
  if (!reason) errors.reason = 'required';
  else if (reason.length > REASON_MAX) errors.reason = 'too_long';
  const requestId = typeof b.requestId === 'string' ? b.requestId : '';
  if (!REQUEST_ID_RE.test(requestId)) errors.requestId = 'invalid';
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, reason, requestId };
}

/** What the hospital is still due: everything counted in B minus what was transferred (transfers less reversals). */
export const unsettledOf = (netTotal: number, transferredTotal: number): number => netTotal - transferredTotal;
/** A transfer may not be larger than what is still due. */
export const exceedsUnsettled = (amount: number, unsettled: number): boolean => amount > Math.max(0, unsettled);
/** Per-hospital lock name: two entries for one hospital never check the balance at the same time. */
export const transferLockKey = (hospitalId: number): string => `settlement_transfer_${hospitalId}`;
