import { LedgerConn, LedgerPool } from './points.ledger';

type Row = Record<string, unknown>;
const rowsOf = (res: unknown): Row[] => (Array.isArray(res) && Array.isArray(res[0]) ? (res[0] as Row[]) : []);
const num = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const CREDITS = ['earn', 'refund', 'admin_add', 'admin'];

export interface BackfillRow { id: number; type: string; amount: number; referenceType: string | null; referenceId: number | null; expiresAt: string | null }
export interface LotPlan { pointId: number; amount: number; remaining: number; expiresAt: string | null }
export interface AllocPlan { pointId: number; pointIndex: number; amount: number }
export interface MemberPlan { lots: LotPlan[]; allocs: AllocPlan[]; balance: number; uncovered: number }

/**
 * Replays one member's ledger from the first row: a credit opens a lot (only the part that lifts the balance above zero), a debit takes from the
 * lots that expire first (a cancelled earning takes from its own lot first). `uncovered` is what the lots could not cover, which a member
 * with a negative balance legitimately has. Pure: the caller writes the plan.
 */
export function planMember(rows: BackfillRow[]): MemberPlan {
  const lots: (LotPlan & { index: number })[] = [];
  const allocs: AllocPlan[] = [];
  const lotByPoint = new Map<number, number>();
  const earnByRef = new Map<string, number>();
  let bal = 0;
  let uncovered = 0;
  for (const r of rows) {
    const credit = CREDITS.includes(r.type);
    const next = credit ? bal + r.amount : bal - r.amount;
    if (credit) {
      const gain = Math.max(0, next) - Math.max(0, bal);
      lotByPoint.set(r.id, lots.length);
      lots.push({ index: lots.length, pointId: r.id, amount: Math.abs(next - bal), remaining: gain, expiresAt: r.expiresAt });
    } else {
      let left = Math.max(0, bal) - Math.max(0, next);
      const first = r.type === 'earn_cancel' && r.referenceType !== null ? earnByRef.get(`${r.referenceType}:${r.referenceId}`) : undefined;
      const order = lots.filter((l) => l.remaining > 0).sort((a, b) =>
        Number(b.pointId === first) - Number(a.pointId === first) || (a.expiresAt ?? '9999-99-99').localeCompare(b.expiresAt ?? '9999-99-99') || a.index - b.index);
      for (const lot of order) {
        if (left <= 0) break;
        const take = Math.min(left, lot.remaining);
        lot.remaining -= take;
        allocs.push({ pointId: r.id, pointIndex: lot.index, amount: take });
        left -= take;
      }
      uncovered += Math.max(0, left);
    }
    if (r.type === 'earn' && r.referenceType !== null) earnByRef.set(`${r.referenceType}:${r.referenceId}`, r.id);
    bal = next;
  }
  return { lots: lots.map(({ index: _i, ...l }) => l), allocs, balance: bal, uncovered };
}

export interface BackfillReport { members: number; rebuilt: number; failed: number[]; mismatches: { member: number; lots: number; balance: number }[]; dryRun: boolean }

async function memberRows(conn: LedgerConn, memberNo: number): Promise<BackfillRow[]> {
  return rowsOf(await conn.query('SELECT id, type, amount, reference_type, reference_id, expires_at FROM gangnamunni_points WHERE member_id = ? ORDER BY id', [memberNo]))
    .map((r) => ({ id: num(r.id), type: String(r.type), amount: num(r.amount), referenceType: r.reference_type == null ? null : String(r.reference_type), referenceId: r.reference_id == null ? null : num(r.reference_id), expiresAt: r.expires_at == null ? null : String(r.expires_at).slice(0, 10) }));
}

/**
 * Rebuilds the lots of every member who has ledger rows, each under its own member lock and transaction. Afterwards it checks that the sum of
 * the lots equals the positive balance of everyone; only a clean check lets the caller switch lots_ready on.
 */
export async function backfillLots(pool: LedgerPool, opts: { dryRun: boolean }): Promise<BackfillReport> {
  const report: BackfillReport = { members: 0, rebuilt: 0, failed: [], mismatches: [], dryRun: opts.dryRun };
  const list = await pool.getConnection();
  let members: number[] = [];
  try {
    members = rowsOf(await list.query('SELECT DISTINCT member_id FROM gangnamunni_points ORDER BY member_id')).map((r) => num(r.member_id));
  } finally { list.release(); }
  report.members = members.length;
  for (const no of members) {
    const conn = await pool.getConnection();
    const lock = `pts_${no}`;
    let held = false;
    try {
      held = num(rowsOf(await conn.query('SELECT GET_LOCK(?, 10) AS got', [lock]))[0]?.got) === 1;
      if (!held) { report.failed.push(no); continue; }
      const plan = planMember(await memberRows(conn, no));
      if (!opts.dryRun) {
        await conn.beginTransaction();
        try {
          await conn.query('DELETE a FROM gangnamunni_point_lot_allocs a JOIN gangnamunni_point_lots l ON l.id = a.lot_id WHERE l.member_id = ?', [no]);
          await conn.query('DELETE FROM gangnamunni_point_lots WHERE member_id = ?', [no]);
          const ids: number[] = [];
          for (const l of plan.lots) {
            const res = await conn.query('INSERT INTO gangnamunni_point_lots (member_id, point_id, amount, remaining, expires_at) VALUES (?, ?, ?, ?, ?)', [no, l.pointId, l.amount, l.remaining, l.expiresAt]);
            ids.push(num(res?.[0]?.insertId));
          }
          for (const a of plan.allocs) await conn.query('INSERT INTO gangnamunni_point_lot_allocs (point_id, lot_id, amount) VALUES (?, ?, ?)', [a.pointId, ids[a.pointIndex], a.amount]);
          await conn.commit();
        } catch (e) {
          await conn.rollback().catch(() => undefined);
          throw e;
        }
      }
      const sum = plan.lots.reduce((s, l) => s + l.remaining, 0);
      if (sum !== Math.max(0, plan.balance)) report.mismatches.push({ member: no, lots: sum, balance: plan.balance });
      report.rebuilt++;
    } catch {
      report.failed.push(no);
    } finally {
      let freed = true;
      if (held) await conn.query('SELECT RELEASE_LOCK(?)', [lock]).catch(() => { freed = false; });
      if (freed) conn.release(); else conn.destroy?.();
    }
  }
  return report;
}

/** The balance the ledger itself shows (last row) must equal the replayed one; a difference is a ledger problem, reported but not fixed here. */
export async function ledgerBalanceMismatches(pool: LedgerPool): Promise<number[]> {
  const conn = await pool.getConnection();
  try {
    const rows = rowsOf(await conn.query(
      `SELECT p.member_id, p.balance FROM gangnamunni_points p
       JOIN (SELECT member_id, MAX(id) AS last_id FROM gangnamunni_points GROUP BY member_id) m ON m.last_id = p.id`));
    const out: number[] = [];
    for (const r of rows) {
      const plan = planMember(await memberRows(conn, num(r.member_id)));
      if (plan.balance !== num(r.balance)) out.push(num(r.member_id));
    }
    return out;
  } finally { conn.release(); }
}
