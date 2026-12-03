import { AdminScope } from '../admin-auth/admin.guard';
import { Fail, parseDay, parsePositiveInt, Query, scopeClause } from '../bookings/bookings.logic';
import { MAX_PAGE, MAX_RANGE_DAYS, PAY_PER_PAGE, TABLE_CAP } from './payments.logic';

export type TransferredSort = 'total' | 'name' | 'last';
export interface TransferredFilters { hospitalId: number; from: string; to: string; sort: TransferredSort; dir: 'asc' | 'desc' }
export interface EntriesFilters { hospitalId: number; from: string; to: string; page: number }

const s = (v: unknown): string => (v == null ? '' : String(v));
const day = (iso: string): number => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const SIGNED = "CASE WHEN x.kind = 'transfer' THEN CAST(x.amount AS SIGNED) ELSE -CAST(x.amount AS SIGNED) END";

/** Both dates or none (none = the whole history); in order; shorter than a year. */
function parseRangePair(raw: Record<string, unknown>): { from: string; to: string } | Fail {
  const hasFrom = s(raw.from).trim() !== '';
  const hasTo = s(raw.to).trim() !== '';
  if (hasFrom !== hasTo) return { error: 'invalid', field: hasFrom ? 'to' : 'from' };
  if (!hasFrom) return { from: '', to: '' };
  const f = parseDay(raw.from); if (!f) return { error: 'invalid', field: 'from' };
  const t = parseDay(raw.to); if (!t) return { error: 'invalid', field: 'to' };
  if (f > t) return { error: 'invalid', field: 'to' };
  if ((day(t) - day(f)) / 86400000 >= MAX_RANGE_DAYS) return { error: 'range_too_long', field: 'to' };
  return { from: f, to: t };
}
const isFailRange = (v: unknown): v is Fail => !!v && typeof v === 'object' && 'error' in (v as object);

export function parseTransferredQuery(raw: Record<string, unknown>): TransferredFilters | Fail {
  const r = parseRangePair(raw);
  if (isFailRange(r)) return r;
  const out: TransferredFilters = { hospitalId: 0, ...r, sort: 'last', dir: 'desc' };
  if (s(raw.hospital_id).trim() !== '') { const id = parsePositiveInt(raw.hospital_id); if (id === null) return { error: 'invalid', field: 'hospital_id' }; out.hospitalId = id; }
  if (s(raw.sort).trim() !== '') { if (!['total', 'name', 'last'].includes(s(raw.sort))) return { error: 'invalid', field: 'sort' }; out.sort = raw.sort as TransferredSort; }
  if (s(raw.dir).trim() !== '') { if (raw.dir !== 'asc' && raw.dir !== 'desc') return { error: 'invalid', field: 'dir' }; out.dir = raw.dir; }
  return out;
}
export function parseEntriesQuery(raw: Record<string, unknown>): EntriesFilters | Fail {
  const r = parseRangePair(raw);
  if (isFailRange(r)) return r;
  const out: EntriesFilters = { hospitalId: 0, ...r, page: 1 };
  if (s(raw.hospital_id).trim() !== '') { const id = parsePositiveInt(raw.hospital_id); if (id === null) return { error: 'invalid', field: 'hospital_id' }; out.hospitalId = id; }
  if (s(raw.page).trim() !== '') { const p = parsePositiveInt(raw.page); if (p === null || p > MAX_PAGE) return { error: 'invalid', field: 'page' }; out.page = p; }
  return out;
}

/** C: one row per hospital that was transferred money in the range (transfers less reversals); a hospital with nothing left after reversals is not listed. */
export function transferredQuery(scope: AdminScope, f: TransferredFilters): Query {
  const sc = scopeClause(scope, f.hospitalId, 'x.hospital_id');
  return {
    sql: `SELECT x.hospital_id, h.name AS hospital_name, SUM(${SIGNED}) AS total, SUM(CASE WHEN x.kind = 'transfer' THEN 1 ELSE 0 END) AS cnt,
                 MAX(CASE WHEN x.kind = 'transfer' THEN x.transferred_on END) AS last_on
            FROM gangnamunni_settlement_transfers x JOIN gangnamunni_hospitals h ON h.id = x.hospital_id
           WHERE ${sc.sql}${f.from ? ' AND x.transferred_on BETWEEN ? AND ?' : ''}
           GROUP BY x.hospital_id, h.name HAVING total > 0 ORDER BY h.name ASC LIMIT ?`,
    values: [...sc.values, ...(f.from ? [f.from, f.to] : []), TABLE_CAP + 1],
  };
}
/** The same per hospital over the whole history, whatever range is chosen. */
export function transferredAllTimeQuery(scope: AdminScope): Query {
  const sc = scopeClause(scope, 0, 'x.hospital_id');
  return { sql: `SELECT x.hospital_id, SUM(${SIGNED}) AS total FROM gangnamunni_settlement_transfers x JOIN gangnamunni_hospitals h ON h.id = x.hospital_id WHERE ${sc.sql} GROUP BY x.hospital_id HAVING total > 0 LIMIT ?`, values: [...sc.values, TABLE_CAP + 1] };
}
/** The ledger rows (newest first), a page of PAY_PER_PAGE plus one to tell whether more exist. */
export function entriesQuery(scope: AdminScope, f: EntriesFilters): Query {
  const sc = scopeClause(scope, f.hospitalId, 'x.hospital_id');
  return {
    sql: `SELECT x.id, x.hospital_id, h.name AS hospital_name, x.kind, x.amount, x.transferred_on, x.memo, x.reversal_of, x.created_by_name, x.created_at,
                 EXISTS(SELECT 1 FROM gangnamunni_settlement_transfers r WHERE r.reversal_of = x.id) AS reversed
            FROM gangnamunni_settlement_transfers x LEFT JOIN gangnamunni_hospitals h ON h.id = x.hospital_id
           WHERE ${sc.sql}${f.from ? ' AND x.transferred_on BETWEEN ? AND ?' : ''}
           ORDER BY x.transferred_on DESC, x.id DESC LIMIT ? OFFSET ?`,
    values: [...sc.values, ...(f.from ? [f.from, f.to] : []), PAY_PER_PAGE + 1, (f.page - 1) * PAY_PER_PAGE],
  };
}

export interface TransferredRow { hospitalId: number; hospitalName: string; total: number; transfers: number; lastTransferOn: string | null }
export const toTransferredRow = (r: Record<string, unknown>): TransferredRow => ({
  hospitalId: Number(r.hospital_id), hospitalName: s(r.hospital_name), total: Number(r.total) || 0, transfers: Number(r.cnt) || 0, lastTransferOn: s(r.last_on).slice(0, 10) || null,
});
export function buildTransferred(rows: TransferredRow[], f: Pick<TransferredFilters, 'sort' | 'dir'>) {
  const total = rows.reduce((a, r) => a + r.total, 0);
  const sign = f.dir === 'asc' ? 1 : -1;
  const hospitals = rows.slice().sort((a, b) => {
    const k = f.sort === 'name' ? a.hospitalName.localeCompare(b.hospitalName) : f.sort === 'total' ? a.total - b.total : (a.lastTransferOn ?? '').localeCompare(b.lastTransferOn ?? '');
    return k !== 0 ? k * sign : a.hospitalName.localeCompare(b.hospitalName);
  });
  return { total, hospitalsCount: rows.length, hospitals };
}

export interface EntryItem {
  id: number; hospitalId: number; hospitalName: string; kind: 'transfer' | 'reversal'; amount: number; transferredOn: string; memo: string; reversalOf: number | null;
  reversed: boolean; reversible: boolean; createdByName: string; createdAt: string;
}
export function toEntry(r: Record<string, unknown>, showAuthors: boolean): EntryItem {
  const kind = r.kind === 'reversal' ? 'reversal' : 'transfer';
  const reversed = Number(r.reversed) === 1;
  return {
    id: Number(r.id), hospitalId: Number(r.hospital_id), hospitalName: s(r.hospital_name), kind, amount: Number(r.amount) || 0, transferredOn: s(r.transferred_on).slice(0, 10), memo: showAuthors ? s(r.memo) : '',
    reversalOf: r.reversal_of == null ? null : Number(r.reversal_of), reversed, reversible: kind === 'transfer' && !reversed, createdByName: showAuthors ? s(r.created_by_name) : '', createdAt: s(r.created_at),
  };
}
