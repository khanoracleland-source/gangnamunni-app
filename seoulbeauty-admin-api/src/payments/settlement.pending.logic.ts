import { AdminScope } from '../admin-auth/admin.guard';
import { Fail, parseDay, parsePositiveInt, Query, scopeClause } from '../bookings/bookings.logic';
import { MAX_RANGE_DAYS, TABLE_CAP } from './payments.logic';

export type PendingFilter = 'balance' | 'all';
export type PendingSort = 'unsettled' | 'name' | 'last_counted';
export type HospitalSettleStatus = 'unsettled' | 'partly_settled' | 'fully_settled';
export interface PendingFilters { hospitalId: number; from: string; to: string; filter: PendingFilter; sort: PendingSort; dir: 'asc' | 'desc' }

const s = (v: unknown): string => (v == null ? '' : String(v));
const day = (iso: string): number => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); };

/** Without `from` and `to` the whole history is taken; with them both, the payments moved to B and the transfers made inside the range. */
export function parsePendingQuery(raw: Record<string, unknown>): PendingFilters | Fail {
  const out: PendingFilters = { hospitalId: 0, from: '', to: '', filter: 'balance', sort: 'unsettled', dir: 'desc' };
  if (s(raw.hospital_id).trim() !== '') { const id = parsePositiveInt(raw.hospital_id); if (id === null) return { error: 'invalid', field: 'hospital_id' }; out.hospitalId = id; }
  const hasFrom = s(raw.from).trim() !== '';
  const hasTo = s(raw.to).trim() !== '';
  if (hasFrom !== hasTo) return { error: 'invalid', field: hasFrom ? 'to' : 'from' };
  if (hasFrom) {
    const f = parseDay(raw.from); if (!f) return { error: 'invalid', field: 'from' };
    const t = parseDay(raw.to); if (!t) return { error: 'invalid', field: 'to' };
    if (f > t) return { error: 'invalid', field: 'to' };
    if ((day(t) - day(f)) / 86400000 >= MAX_RANGE_DAYS) return { error: 'range_too_long', field: 'to' };
    out.from = f; out.to = t;
  }
  if (s(raw.filter).trim() !== '') { if (raw.filter !== 'balance' && raw.filter !== 'all') return { error: 'invalid', field: 'filter' }; out.filter = raw.filter; }
  if (s(raw.sort).trim() !== '') { if (raw.sort !== 'unsettled' && raw.sort !== 'name' && raw.sort !== 'last_counted') return { error: 'invalid', field: 'sort' }; out.sort = raw.sort; }
  if (s(raw.dir).trim() !== '') { if (raw.dir !== 'asc' && raw.dir !== 'desc') return { error: 'invalid', field: 'dir' }; out.dir = raw.dir; }
  return out;
}

/** One row per hospital: payments moved to B, and transfers (transfers less reversals), each cut to the admin's scope and the range. */
export function pendingQuery(scope: AdminScope, f: PendingFilters): Query {
  const sc = scopeClause(scope, f.hospitalId, 'hospital_id');
  const range = f.from ? [f.from, f.to] : [];
  return {
    sql: `SELECT t.hospital_id, h.name AS hospital_name, SUM(t.paid) AS paid, SUM(t.fee) AS fee, SUM(t.net) AS net, SUM(t.transferred) AS transferred,
                 MAX(t.last_on) AS last_on, SUM(t.payments) AS payments, SUM(t.unconfirmed) AS unconfirmed
            FROM (
              SELECT hospital_id, SUM(paid_amount) AS paid, SUM(fee_amount) AS fee, SUM(net_amount) AS net, 0 AS transferred, MAX(moved_on) AS last_on, COUNT(*) AS payments, SUM(1 - rate_confirmed) AS unconfirmed
                FROM gangnamunni_settlement_moves WHERE ${sc.sql}${f.from ? ' AND moved_on BETWEEN ? AND ?' : ''} GROUP BY hospital_id
              UNION ALL
              SELECT hospital_id, 0, 0, 0, SUM(CASE WHEN kind = 'transfer' THEN CAST(amount AS SIGNED) ELSE -CAST(amount AS SIGNED) END), NULL, 0, 0
                FROM gangnamunni_settlement_transfers WHERE ${sc.sql}${f.from ? ' AND transferred_on BETWEEN ? AND ?' : ''} GROUP BY hospital_id
            ) t JOIN gangnamunni_hospitals h ON h.id = t.hospital_id
           GROUP BY t.hospital_id, h.name ORDER BY h.name ASC LIMIT ?`,
    values: [...sc.values, ...range, ...sc.values, ...range, TABLE_CAP + 1],
  };
}

export interface PendingRow {
  hospitalId: number; hospitalName: string; paid: number; fee: number; net: number; transferred: number; unsettled: number;
  status: HospitalSettleStatus; lastCountedOn: string | null; payments: number; unconfirmed: number;
}
export const statusOf = (net: number, transferred: number): HospitalSettleStatus => (net - transferred <= 0 ? 'fully_settled' : transferred > 0 ? 'partly_settled' : 'unsettled');

export function toPendingRow(r: Record<string, unknown>): PendingRow {
  const net = Number(r.net) || 0;
  const transferred = Number(r.transferred) || 0;
  const last = s(r.last_on).slice(0, 10);
  return {
    hospitalId: Number(r.hospital_id), hospitalName: s(r.hospital_name), paid: Number(r.paid) || 0, fee: Number(r.fee) || 0, net, transferred, unsettled: net - transferred,
    status: statusOf(net, transferred), lastCountedOn: last || null, payments: Number(r.payments) || 0, unconfirmed: Number(r.unconfirmed) || 0,
  };
}

export interface PendingTotals { paid: number; fee: number; net: number; transferred: number; unsettled: number; payments: number; unconfirmed: number; hospitals: number }
/** Totals of every hospital in the scope and range (the filter does not change them), the filtered, sorted rows, and how many hospitals each filter shows. */
export function buildPending(rows: PendingRow[], f: PendingFilters) {
  const totals: PendingTotals = rows.reduce((a, r) => ({
    paid: a.paid + r.paid, fee: a.fee + r.fee, net: a.net + r.net, transferred: a.transferred + r.transferred, unsettled: a.unsettled + r.unsettled,
    payments: a.payments + r.payments, unconfirmed: a.unconfirmed + r.unconfirmed, hospitals: a.hospitals + 1,
  }), { paid: 0, fee: 0, net: 0, transferred: 0, unsettled: 0, payments: 0, unconfirmed: 0, hospitals: 0 });
  const withBalance = rows.filter((r) => r.unsettled > 0);
  const shown = (f.filter === 'balance' ? withBalance : rows).slice();
  const sign = f.dir === 'asc' ? 1 : -1;
  shown.sort((a, b) => {
    const k = f.sort === 'name' ? a.hospitalName.localeCompare(b.hospitalName) : f.sort === 'last_counted' ? (a.lastCountedOn ?? '').localeCompare(b.lastCountedOn ?? '') : a.unsettled - b.unsettled;
    return k !== 0 ? k * sign : a.hospitalName.localeCompare(b.hospitalName);
  });
  return { totals, counts: { withBalance: withBalance.length, all: rows.length }, hospitals: shown };
}
