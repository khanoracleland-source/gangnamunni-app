import { Inject, Injectable, Logger, Optional, ServiceUnavailableException } from '@nestjs/common';
import { DB_RW, RwDb, RwDbProvider } from '../db/db.module';
import { FeeRate } from './payment-fees.logic';
import { POINTS_SQL, seoulToday, TEST_PROVIDERS } from './payments.logic';
import { BlockReason, MoveCandidate, MoveRow, planMoves } from './settlement.logic';

/** One pass reads at most this many payments; the next pass takes the rest. */
export const MOVE_BATCH = 5000;
const LOCK_NAME = 'settlement_move';

export interface MoveResult { day: string; candidates: number; moved: number; blocked: Record<BlockReason, number>; capped: boolean; dryRun: boolean; skipped?: 'locked' }

/**
 * A -> B: every paid booking payment whose booking is `completed` (and dated on or before the day) is moved once: the fee rate in force on the
 * move day is fixed on a row of gangnamunni_settlement_moves. Run each night at 23:50 (Seoul) by `npm run settlement-move`. Safe to run again:
 * a payment already moved is never read as a candidate and the insert ignores a duplicate.
 */
@Injectable()
export class SettlementMoveService {
  private readonly log = new Logger('SettlementMove');
  constructor(@Optional() @Inject(DB_RW) private readonly rw: RwDbProvider | null) {}

  async run(day: string = seoulToday(), opts: { dryRun?: boolean } = {}): Promise<MoveResult> {
    const pool: RwDb | null = this.rw?.get() ?? null;
    if (!pool) { this.log.warn('write pool not configured (DB_RW_USER is empty)'); throw new ServiceUnavailableException({ error: 'write_unavailable' }); }
    const conn = await pool.getConnection();
    let locked = false;
    let lockLost = false;
    const result: MoveResult = { day, candidates: 0, moved: 0, blocked: { no_method: 0, no_rate: 0, nothing_paid: 0 }, capped: false, dryRun: !!opts.dryRun };
    try {
      const [got] = (await conn.query('SELECT GET_LOCK(?, 0) AS acquired', [LOCK_NAME])) as any;
      if (Number(got?.[0]?.acquired) !== 1) { result.skipped = 'locked'; return result; }
      locked = true;

      const [rateRows] = (await conn.query('SELECT pay_method, rate_bp, effective_from, valid_until FROM gangnamunni_payment_fee_rates ORDER BY effective_from ASC')) as any;
      const rates: FeeRate[] = (Array.isArray(rateRows) ? rateRows : []).map((r: Record<string, unknown>) => ({
        payMethod: String(r.pay_method) as FeeRate['payMethod'], rateBp: Number(r.rate_bp), effectiveFrom: String(r.effective_from).slice(0, 10),
        validUntil: r.valid_until == null ? null : String(r.valid_until).slice(0, 10),
      }));

      const [rows] = (await conn.query(
        `SELECT p.id, p.hospital_id, p.pay_method, p.amount, p.refunded_amount, ${POINTS_SQL} AS points
           FROM gangnamunni_platform_payments p
           JOIN gangnamunni_bookings b ON b.id = p.booking_id
           LEFT JOIN gangnamunni_settlement_moves m ON m.payment_id = p.id
          WHERE p.payment_type = 'booking' AND p.funds_recipient = 'hospital' AND p.provider NOT IN (${TEST_PROVIDERS.map(() => '?').join(', ')})
            AND p.status IN ('paid', 'partially_refunded') AND b.status = 'completed' AND b.booking_date IS NOT NULL AND b.booking_date <= ?
            AND m.payment_id IS NULL
          ORDER BY p.id ASC LIMIT ?`,
        [...TEST_PROVIDERS, day, MOVE_BATCH + 1])) as any;
      const all: MoveCandidate[] = (Array.isArray(rows) ? rows : []).map((r: Record<string, unknown>) => ({
        paymentId: Number(r.id), hospitalId: Number(r.hospital_id), payMethod: String(r.pay_method ?? ''), amount: Number(r.amount), refunded: Number(r.refunded_amount) || 0, points: Number(r.points) || 0,
      }));
      result.capped = all.length > MOVE_BATCH;
      const candidates = all.slice(0, MOVE_BATCH);
      result.candidates = candidates.length;

      const plan = planMoves(candidates, rates, day);
      for (const b of plan.blocked) result.blocked[b.reason] += 1;
      if (!opts.dryRun && plan.rows.length) {
        await conn.beginTransaction();
        try {
          const values = plan.rows.map((r: MoveRow) => [r.paymentId, r.hospitalId, r.movedOn, r.payMethod, r.feeRateBp, r.rateConfirmed ? 1 : 0, r.paidAmount, r.feeAmount, r.pointsAmount, r.netAmount]);
          const [ins] = (await conn.query(
            'INSERT IGNORE INTO gangnamunni_settlement_moves (payment_id, hospital_id, moved_on, pay_method, fee_rate_bp, rate_confirmed, paid_amount, fee_amount, points_amount, net_amount) VALUES ?',
            [values])) as any;
          await conn.commit();
          result.moved = Number(ins?.affectedRows) || 0;
          if (result.moved !== plan.rows.length) this.log.warn(`settlement move ${day}: planned ${plan.rows.length} rows, stored ${result.moved} (the rest were already moved or refused)`);
        } catch (e) { await conn.rollback().catch(() => undefined); throw e; }
      }
      this.log.log(`settlement move ${day}${opts.dryRun ? ' (dry run)' : ''}: candidates=${result.candidates} moved=${result.moved} blocked(no_method=${result.blocked.no_method}, no_rate=${result.blocked.no_rate}, nothing_paid=${result.blocked.nothing_paid})${result.capped ? ' capped' : ''}`);
      return result;
    } finally {
      if (locked) {
        try { await conn.query('SELECT RELEASE_LOCK(?)', [LOCK_NAME]); } catch { lockLost = true; }
      }
      if (lockLost && conn.destroy) conn.destroy(); else conn.release();
    }
  }
}
