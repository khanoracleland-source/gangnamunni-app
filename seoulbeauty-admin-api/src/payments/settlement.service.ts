import { BadRequestException, Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { AdminScope } from '../admin-auth/admin.guard';
import { isFail } from '../bookings/bookings.logic';
import { DB, Db } from '../db/db.module';
import { isMissingObject } from '../hospitals/hospitals.treatments.logic';
import { PAY_PER_PAGE, TABLE_CAP } from './payments.logic';
import { heldHospitalsQuery, heldListQuery, heldTotalsQuery, parseHeldQuery, toHeldHospital, toHeldItem } from './settlement.held.logic';
import { buildPending, parsePendingQuery, pendingQuery, toPendingRow } from './settlement.pending.logic';
import { buildTransferred, entriesQuery, parseEntriesQuery, parseTransferredQuery, toEntry, toTransferredRow, transferredAllTimeQuery, transferredQuery } from './settlement.transferred.logic';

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

  /** A: the payments that still wait for the nightly move, a page of them, the totals of what the filter matches, and the hospitals that hold money (only these). */
  async held(scope: AdminScope, raw: Record<string, unknown>) {
    const f = parseHeldQuery(raw);
    if (isFail(f)) throw new BadRequestException(f);
    const totalRows = await this.run(heldTotalsQuery(scope, f));
    const total = Number(totalRows[0]?.cnt) || 0;
    const totalPages = Math.max(1, Math.ceil(total / PAY_PER_PAGE));
    const page = Math.min(f.page, totalPages);
    const [rows, hospitalRows] = await Promise.all([this.run(heldListQuery(scope, { ...f, page })), this.run(heldHospitalsQuery(scope))]);
    return {
      sort: f.sort, dir: f.dir, items: rows.map(toHeldItem), total, amount: Number(totalRows[0]?.amount) || 0, page, perPage: PAY_PER_PAGE, totalPages,
      hospitals: hospitalRows.slice(0, TABLE_CAP).map(toHeldHospital), hospitalsTruncated: hospitalRows.length > TABLE_CAP,
    };
  }

  /** C: the hospitals that were transferred money (in the range, or ever), the total, and the total over the whole history. */
  async transferred(scope: AdminScope, raw: Record<string, unknown>) {
    const f = parseTransferredQuery(raw);
    if (isFail(f)) throw new BadRequestException(f);
    const [rows, allRows] = await Promise.all([this.run(transferredQuery(scope, f)), this.run(transferredAllTimeQuery(scope))]);
    const built = buildTransferred(rows.slice(0, TABLE_CAP).map(toTransferredRow), f);
    return {
      from: f.from || null, to: f.to || null, sort: f.sort, dir: f.dir, truncated: rows.length > TABLE_CAP, ...built,
      allTime: { total: allRows.slice(0, TABLE_CAP).reduce((a, r) => a + (Number(r.total) || 0), 0), hospitalsCount: Math.min(allRows.length, TABLE_CAP), truncated: allRows.length > TABLE_CAP },
    };
  }

  /** The ledger of transfers and reversals (newest first), for one hospital or all in the scope. Who entered a row: super admins only. */
  async entries(scope: AdminScope, showAuthors: boolean, raw: Record<string, unknown>) {
    const f = parseEntriesQuery(raw);
    if (isFail(f)) throw new BadRequestException(f);
    const rows = await this.run(entriesQuery(scope, f));
    return { items: rows.slice(0, PAY_PER_PAGE).map((r) => toEntry(r, showAuthors)), page: f.page, perPage: PAY_PER_PAGE, hasMore: rows.length > PAY_PER_PAGE, from: f.from || null, to: f.to || null };
  }

  /** The three boxes of the page: A (held now), B (still due to hospitals) and C (transferred in all). Also how the page learns that settlement is switched on. */
  async overview(scope: AdminScope) {
    const defaults = parsePendingQuery({});
    if (isFail(defaults)) throw new BadRequestException(defaults);
    const [heldRows, pendingRows, allRows] = await Promise.all([this.run(heldHospitalsQuery(scope)), this.run(pendingQuery(scope, defaults)), this.run(transferredAllTimeQuery(scope))]);
    const held = heldRows.slice(0, TABLE_CAP).map(toHeldHospital);
    const pending = buildPending(pendingRows.slice(0, TABLE_CAP).map(toPendingRow), defaults);
    return {
      held: { payments: held.reduce((a, h) => a + h.payments, 0), amount: held.reduce((a, h) => a + h.amount, 0), hospitals: held.length },
      pending: { unsettled: pending.totals.unsettled, hospitals: pending.counts.withBalance },
      transferred: { total: allRows.slice(0, TABLE_CAP).reduce((a, r) => a + (Number(r.total) || 0), 0), hospitals: Math.min(allRows.length, TABLE_CAP) },
      truncated: heldRows.length > TABLE_CAP || pendingRows.length > TABLE_CAP || allRows.length > TABLE_CAP,
    };
  }
}
