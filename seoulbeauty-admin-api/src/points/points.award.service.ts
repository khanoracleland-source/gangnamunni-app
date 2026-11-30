import { Inject, Injectable, Logger } from '@nestjs/common';
import { DB_RW, RwDbProvider } from '../db/db.module';
import { earn, LedgerPool, revokeEarn } from './points.ledger';

const num = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

/**
 * Gives and takes back points for what an admin decides: a review approved, a booking completed. Each of the two has its own switch
 * (ADMIN_REVIEWS_POINTS, ADMIN_BOOKINGS_POINTS, off by default). It runs after the admin's own change is committed and never throws:
 * a failure is logged with the ids, and the same call can be repeated because each reference pays once.
 */
@Injectable()
export class PointsAwardService {
  private readonly log = new Logger('PointsAward');

  constructor(@Inject(DB_RW) private readonly rw: RwDbProvider) {}

  private pool(): LedgerPool | null {
    return (this.rw.get() as unknown as LedgerPool | null) ?? null;
  }

  private async memberNo(pool: LedgerPool, mbId: string): Promise<number> {
    if (!mbId) return 0;
    const conn = await pool.getConnection();
    try {
      const res = await conn.query('SELECT mb_no FROM g5_member WHERE mb_id = ? LIMIT 1', [mbId]);
      return num((Array.isArray(res) && Array.isArray(res[0]) ? res[0][0] : undefined)?.mb_no);
    } finally {
      conn.release();
    }
  }

  private async run(what: string, id: number, fn: (pool: LedgerPool) => Promise<unknown>): Promise<void> {
    const pool = this.pool();
    if (!pool) { this.log.warn(`${what} #${id}: write pool not configured, points not changed`); return; }
    try {
      const out = (await fn(pool)) as { status?: string; reason?: string; error?: string } | undefined;
      if (out?.status === 'failed') this.log.error(`${what} #${id}: points failed (${out.error})`);
      else if (out?.status === 'awarded') this.log.log(`${what} #${id}: points ${what.endsWith('removed') || what.endsWith('cancelled') ? 'taken back' : 'given'}`);
    } catch (e) {
      this.log.error(`${what} #${id}: points failed (${(e as Error).message})`);
    }
  }

  /** The author of an approved review earns the review amount. */
  async reviewApproved(reviewId: number, authorLoginId: string): Promise<void> {
    if (process.env.ADMIN_REVIEWS_POINTS !== '1') return;
    await this.run('review approved', reviewId, async (pool) => {
      const memberNo = await this.memberNo(pool, authorLoginId);
      if (memberNo <= 0) return { status: 'skipped', reason: 'no_member' };
      return earn(pool, { memberNo, kind: 'review', refType: 'review', refId: reviewId, reason: '후기 승인 적립' });
    });
  }

  /** A review that is deleted takes its points back. */
  async reviewRemoved(reviewId: number): Promise<void> {
    if (process.env.ADMIN_REVIEWS_POINTS !== '1') return;
    await this.run('review removed', reviewId, (pool) => revokeEarn(pool, { refType: 'review', refId: reviewId, reason: '후기 삭제 회수' }));
  }

  /** A completed booking that was really paid earns a share of its price. */
  async bookingCompleted(bookingId: number): Promise<void> {
    if (process.env.ADMIN_BOOKINGS_POINTS !== '1') return;
    await this.run('booking completed', bookingId, async (pool) => {
      const conn = await pool.getConnection();
      let mbId = '';
      let price = 0;
      let paid = false;
      try {
        const b = await conn.query('SELECT mb_id, price FROM gangnamunni_bookings WHERE id = ? LIMIT 1', [bookingId]);
        const row = Array.isArray(b) && Array.isArray(b[0]) ? b[0][0] : undefined;
        mbId = String(row?.mb_id ?? '');
        price = num(row?.price);
        const p = await conn.query("SELECT id FROM gangnamunni_platform_payments WHERE payment_type = 'booking' AND booking_id = ? AND status IN ('paid', 'partially_refunded') LIMIT 1", [bookingId]);
        paid = Array.isArray(p) && Array.isArray(p[0]) && p[0].length > 0;
      } finally {
        conn.release();
      }
      if (!paid || price <= 0) return { status: 'skipped', reason: 'not_paid' };
      const memberNo = await this.memberNo(pool, mbId);
      if (memberNo <= 0) return { status: 'skipped', reason: 'no_member' };
      return earn(pool, { memberNo, kind: 'booking', refType: 'booking', refId: bookingId, reason: '예약 시술 완료 적립', price });
    });
  }

  /** A cancelled booking takes the points of its completion back. */
  async bookingCancelled(bookingId: number): Promise<void> {
    if (process.env.ADMIN_BOOKINGS_POINTS !== '1') return;
    await this.run('booking cancelled', bookingId, (pool) => revokeEarn(pool, { refType: 'booking', refId: bookingId, reason: '예약 취소 회수' }));
  }
}
