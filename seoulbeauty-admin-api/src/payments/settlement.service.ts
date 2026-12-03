import { BadRequestException, Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { AdminScope } from '../admin-auth/admin.guard';
import { isFail } from '../bookings/bookings.logic';
import { DB, Db } from '../db/db.module';
import { isMissingObject } from '../hospitals/hospitals.treatments.logic';
import { TABLE_CAP } from './payments.logic';
import { buildPending, parsePendingQuery, pendingQuery, toPendingRow } from './settlement.pending.logic';

/** Reading the settlement figures (nothing here writes). Everything is cut to the admin's scope. */
@Injectable()
export class SettlementService {
  private readonly log = new Logger('Settlement');
  constructor(@Inject(DB) private readonly db: Db) {}

  private async run(q: { sql: string; values: unknown[] }): Promise<Record<string, unknown>[]> {
    try {
      const [rows] = (await this.db.query(q.sql, q.values)) as any;
      return Array.isArray(rows) ? rows : [];
    } catch (e) {
      if (isMissingObject(e)) { this.log.warn(`settlement tables unavailable: ${(e as { code?: string })?.code || (e as Error)?.message}`); throw new ServiceUnavailableException({ error: 'settlement_unavailable' }); }
      throw e;
    }
  }

  /** B: the hospitals with money counted but not (fully) transferred, with the five figures. Without a range the whole history. */
  async pending(scope: AdminScope, raw: Record<string, unknown>) {
    const f = parsePendingQuery(raw);
    if (isFail(f)) throw new BadRequestException(f);
    const rows = await this.run(pendingQuery(scope, f));
    const truncated = rows.length > TABLE_CAP;
    const built = buildPending(rows.slice(0, TABLE_CAP).map(toPendingRow), f);
    return { from: f.from || null, to: f.to || null, filter: f.filter, sort: f.sort, dir: f.dir, truncated, ...built };
  }
}
