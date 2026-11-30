import { Inject, Injectable, Logger } from '@nestjs/common';
import { DB, DbPool } from '../db/db.module';
import { earn, LedgerPool } from './points.ledger';

/**
 * Gives a new member the sign-up points (the `signup_point` setting) once, under the same reference the old sign-up code used, so a second
 * try from either side pays nothing more. Off unless APP_POINTS_SIGNUP=1. It never throws: the account already exists.
 */
@Injectable()
export class PointsEarnService {
  private readonly log = new Logger('PointsEarn');

  constructor(@Inject(DB) private readonly db: DbPool) {}

  async signedUp(mbId: string): Promise<void> {
    if (process.env.APP_POINTS_SIGNUP !== '1' || !mbId || !this.db.getConnection) return;
    try {
      const [rows] = (await this.db.query('SELECT mb_no FROM g5_member WHERE mb_id = ? LIMIT 1', [mbId])) as any;
      const memberNo = Number((rows as any[])[0]?.mb_no) || 0;
      if (memberNo <= 0) return;
      const out = await earn(this.db as unknown as LedgerPool, { memberNo, kind: 'signup', refType: 'signup', refId: memberNo, reason: '신규 가입 포인트 증정' });
      if (out.status === 'failed') this.log.error(`sign-up points for member ${memberNo} failed (${out.error})`);
    } catch (e) {
      this.log.error(`sign-up points failed (${(e as Error).message})`);
    }
  }
}
