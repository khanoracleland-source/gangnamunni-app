import { AdminScope } from '../admin-auth/admin.guard';
import { Fail, parsePositiveInt, Query, scopeClause } from '../bookings/bookings.logic';
import { DEAD_BOOKING_STATUSES, MAX_PAGE, PAY_PER_PAGE, TABLE_CAP, TEST_PROVIDERS } from './payments.logic';

export type HeldSort = 'treatment_time' | 'paid_at' | 'amount' | 'hospital';
export interface HeldFilters { hospitalId: number; sort: HeldSort; dir: 'asc' | 'desc'; page: number }

const s = (v: unknown): string => (v == null ? '' : String(v));
const NET = '(p.amount - p.refunded_amount)';

/**
 * A (held): paid booking payments that have not moved to B yet. A refunded payment, and a payment whose booking was cancelled / refunded / no-show, are not
 * shown (they need a refund, not more waiting). A completed treatment stays here until the nightly move.
 */
const FROM_WHERE = `FROM gangnamunni_platform_payments p
  LEFT JOIN gangnamunni_bookings b ON b.id = p.booking_id
  LEFT JOIN gangnamunni_settlement_moves m ON m.payment_id = p.id
 WHERE p.payment_type = 'booking' AND p.funds_recipient = 'hospital' AND p.provider NOT IN (${TEST_PROVIDERS.map(() => '?').join(', ')})
   AND p.status IN ('paid', 'partially_refunded') AND COALESCE(b.status, '') NOT IN (${DEAD_BOOKING_STATUSES.map((x) => `'${x}'`).join(', ')}) AND b.id IS NOT NULL AND m.payment_id IS NULL`;

export function parseHeldQuery(raw: Record<string, unknown>): HeldFilters | Fail {
  const out: HeldFilters = { hospitalId: 0, sort: 'treatment_time', dir: 'asc', page: 1 };
  if (s(raw.hospital_id).trim() !== '') { const id = parsePositiveInt(raw.hospital_id); if (id === null) return { error: 'invalid', field: 'hospital_id' }; out.hospitalId = id; }
  if (s(raw.sort).trim() !== '') { if (!['treatment_time', 'paid_at', 'amount', 'hospital'].includes(s(raw.sort))) return { error: 'invalid', field: 'sort' }; out.sort = raw.sort as HeldSort; }
  if (s(raw.dir).trim() !== '') { if (raw.dir !== 'asc' && raw.dir !== 'desc') return { error: 'invalid', field: 'dir' }; out.dir = raw.dir; }
  if (s(raw.page).trim() !== '') { const p = parsePositiveInt(raw.page); if (p === null || p > MAX_PAGE) return { error: 'invalid', field: 'page' }; out.page = p; }
  return out;
}

/** ORDER BY is built from this table only (never from the request). */
const ORDER: Record<HeldSort, (d: string) => string> = {
  treatment_time: (d) => `b.booking_date ${d}, b.booking_time ${d}, p.id ${d}`,
  paid_at: (d) => `p.paid_at ${d}, p.id ${d}`,
  amount: (d) => `${NET} ${d}, p.id ${d}`,
  hospital: (d) => `p.hospital_name ${d}, b.booking_date ASC, p.id ASC`,
};

export function heldListQuery(scope: AdminScope, f: HeldFilters): Query {
  const sc = scopeClause(scope, f.hospitalId, 'p.hospital_id');
  const dir = f.dir === 'desc' ? 'DESC' : 'ASC';
  return {
    sql: `SELECT p.id, p.booking_id, p.hospital_id, p.hospital_name, p.patient_name, p.treatment_name, p.pay_method, ${NET} AS amount, p.paid_at,
                 b.status AS booking_status, b.booking_date, b.booking_time
            ${FROM_WHERE} AND ${sc.sql} ORDER BY ${ORDER[f.sort](dir)} LIMIT ? OFFSET ?`,
    values: [...TEST_PROVIDERS, ...sc.values, PAY_PER_PAGE, (f.page - 1) * PAY_PER_PAGE],
  };
}
export function heldTotalsQuery(scope: AdminScope, f: HeldFilters): Query {
  const sc = scopeClause(scope, f.hospitalId, 'p.hospital_id');
  return { sql: `SELECT COUNT(*) AS cnt, COALESCE(SUM(${NET}), 0) AS amount ${FROM_WHERE} AND ${sc.sql}`, values: [...TEST_PROVIDERS, ...sc.values] };
}
/** The hospitals that hold money right now (the hospital list of A lists only these), whatever hospital is chosen. */
export function heldHospitalsQuery(scope: AdminScope): Query {
  const sc = scopeClause(scope, 0, 'p.hospital_id');
  return {
    sql: `SELECT p.hospital_id, MAX(p.hospital_name) AS hospital_name, COUNT(*) AS cnt, COALESCE(SUM(${NET}), 0) AS amount, MIN(b.booking_date) AS next_visit
            ${FROM_WHERE} AND ${sc.sql} GROUP BY p.hospital_id ORDER BY hospital_name ASC LIMIT ?`,
    values: [...TEST_PROVIDERS, ...sc.values, TABLE_CAP + 1],
  };
}

export interface HeldItem {
  id: number; bookingId: number; hospitalId: number; hospitalName: string; patientName: string; treatmentName: string; payMethod: string; amount: number; paidAt: string;
  visitDate: string; visitTime: string; completed: boolean;
  /** The payment method was never recorded: the nightly move cannot price it and leaves it here. */
  blocked: 'no_method' | null;
}
export function toHeldItem(r: Record<string, unknown>): HeldItem {
  const method = s(r.pay_method);
  return {
    id: Number(r.id), bookingId: Number(r.booking_id) || 0, hospitalId: Number(r.hospital_id) || 0, hospitalName: s(r.hospital_name), patientName: s(r.patient_name), treatmentName: s(r.treatment_name),
    payMethod: method, amount: Number(r.amount) || 0, paidAt: s(r.paid_at), visitDate: s(r.booking_date).slice(0, 10), visitTime: s(r.booking_time).slice(0, 5),
    completed: s(r.booking_status) === 'completed', blocked: method === 'card' || method === 'bank_transfer' ? null : 'no_method',
  };
}
export interface HeldHospital { hospitalId: number; hospitalName: string; payments: number; amount: number; nextVisit: string | null }
export const toHeldHospital = (r: Record<string, unknown>): HeldHospital => ({
  hospitalId: Number(r.hospital_id), hospitalName: s(r.hospital_name), payments: Number(r.cnt) || 0, amount: Number(r.amount) || 0, nextVisit: s(r.next_visit).slice(0, 10) || null,
});
