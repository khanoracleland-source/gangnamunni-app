import { BadRequestException, ConflictException, HttpException, Inject, Injectable, Logger, NotFoundException, Optional, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { parsePositiveInt } from '../bookings/bookings.logic';
import { DB_RW, RwConnection, RwDb, RwDbProvider } from '../db/db.module';
import { seoulToday } from './payments.logic';
import { exceedsUnsettled, parseReverseBody, parseTransferBody, transferLockKey, unsettledOf } from './settlement.transfers.logic';

export interface TransferActor { id: number; name: string }
const UNAVAILABLE_CODES = ['ER_ACCESS_DENIED_ERROR', 'ER_DBACCESS_DENIED_ERROR', 'ER_TABLEACCESS_DENIED_ERROR', 'ER_COLUMNACCESS_DENIED_ERROR', 'ER_NO_SUCH_TABLE', 'ER_CON_COUNT_ERROR', 'ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'EHOSTUNREACH', 'PROTOCOL_CONNECTION_LOST'];
const isBusy = (e: { code?: string; errno?: number }): boolean => ['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT'].includes(e?.code || '') || [1205, 1213].includes(e?.errno || 0);
const rowsOf = (r: unknown): Record<string, unknown>[] => (Array.isArray(r) ? (r as Record<string, unknown>[]) : []);

/**
 * B -> C: money transferred to a hospital's account, recorded by a super admin after sending it in Inicis. The ledger only grows: a mistake is undone by a
 * reversal row (same amount, dated today). One hospital is handled at a time (GET_LOCK), so two entries never pass the balance check together.
 */
@Injectable()
export class SettlementTransfersService {
  private readonly log = new Logger('SettlementTransfers');
  constructor(@Optional() @Inject(DB_RW) private readonly rw: RwDbProvider | null) {}

  private pool(): RwDb {
    const pool = this.rw?.get() ?? null;
    if (!pool) { this.log.warn('write pool not configured (DB_RW_USER is empty)'); throw new ServiceUnavailableException({ error: 'write_unavailable' }); }
    return pool;
  }
  private fail(e: unknown): never {
    if (e instanceof HttpException) throw e;
    const err = e as { code?: string; errno?: number; message?: string };
    if (UNAVAILABLE_CODES.includes(err?.code || '')) { this.log.warn(`write database unavailable: ${err.message}`); throw new ServiceUnavailableException({ error: 'write_unavailable' }); }
    if (isBusy(err)) { this.log.warn(`settlement write busy: ${err.message}`); throw new ServiceUnavailableException({ error: 'busy' }); }
    throw e;
  }
  private async lock(conn: RwConnection, hospitalId: number): Promise<string> {
    const key = transferLockKey(hospitalId);
    const [got] = (await conn.query('SELECT GET_LOCK(?, 5) AS acquired', [key])) as any;
    if (Number(rowsOf(got)[0]?.acquired) !== 1) throw new ConflictException({ error: 'busy' });
    return key;
  }
  private async unlock(conn: RwConnection, key: string): Promise<void> {
    if (!key) { conn.release(); return; }
    try { await conn.query('SELECT RELEASE_LOCK(?)', [key]); conn.release(); } catch { if (conn.destroy) conn.destroy(); else conn.release(); }
  }
  /** What the hospital is still due, read inside the transaction. */
  private async unsettled(conn: RwConnection, hospitalId: number): Promise<number> {
    const [net] = (await conn.query('SELECT COALESCE(SUM(net_amount), 0) AS v FROM gangnamunni_settlement_moves WHERE hospital_id = ?', [hospitalId])) as any;
    const [tr] = (await conn.query("SELECT COALESCE(SUM(CASE WHEN kind = 'transfer' THEN CAST(amount AS SIGNED) ELSE -CAST(amount AS SIGNED) END), 0) AS v FROM gangnamunni_settlement_transfers WHERE hospital_id = ?", [hospitalId])) as any;
    return unsettledOf(Number(rowsOf(net)[0]?.v) || 0, Number(rowsOf(tr)[0]?.v) || 0);
  }

  async record(actor: TransferActor, body: unknown): Promise<{ ok: true; id: number; hospitalId: number; amount: number; unsettled: number; replay: boolean }> {
    const parsed = parseTransferBody(body, seoulToday());
    if (!parsed.ok) throw new BadRequestException({ error: 'validation', errors: parsed.errors });
    const b = parsed.body;
    const conn = await this.pool().getConnection();
    let key = '';
    try {
      key = await this.lock(conn, b.hospitalId);
      const [again] = (await conn.query('SELECT id, hospital_id, kind, amount, transferred_on FROM gangnamunni_settlement_transfers WHERE request_id = ?', [b.requestId])) as any;
      const seen = rowsOf(again)[0];
      if (seen) {
        // The same attempt sent twice: the first one stands, nothing more is written. A different payload under the same id is a mistake.
        if (Number(seen.hospital_id) === b.hospitalId && seen.kind === 'transfer' && Number(seen.amount) === b.amount) return { ok: true, id: Number(seen.id), hospitalId: b.hospitalId, amount: b.amount, unsettled: await this.unsettled(conn, b.hospitalId), replay: true };
        throw new ConflictException({ error: 'conflict' });
      }
      await conn.beginTransaction();
      try {
        const due = await this.unsettled(conn, b.hospitalId);
        if (exceedsUnsettled(b.amount, due)) { await conn.rollback(); throw new UnprocessableEntityException({ error: 'validation', errors: { amount: 'exceeds_unsettled' }, unsettled: Math.max(0, due) }); }
        const [ins] = (await conn.query(
          "INSERT INTO gangnamunni_settlement_transfers (hospital_id, kind, amount, transferred_on, memo, request_id, created_by, created_by_name) VALUES (?, 'transfer', ?, ?, ?, ?, ?, ?)",
          [b.hospitalId, b.amount, b.transferredOn, b.memo, b.requestId, actor.id, actor.name.slice(0, 191)])) as any;
        await conn.commit();
        this.log.log(`transfer recorded: admin=${actor.id} hospital=${b.hospitalId} amount=${b.amount} on=${b.transferredOn} id=${Number(ins?.insertId) || 0}`);
        return { ok: true, id: Number(ins?.insertId) || 0, hospitalId: b.hospitalId, amount: b.amount, unsettled: due - b.amount, replay: false };
      } catch (e) {
        await conn.rollback().catch(() => undefined);
        const err = e as { code?: string; errno?: number };
        if (err?.code === 'ER_DUP_ENTRY' || err?.errno === 1062) throw new ConflictException({ error: 'conflict' });
        throw e;
      }
    } catch (e) { this.fail(e); } finally { await this.unlock(conn, key); }
  }

  /** Undoes a recorded transfer: a reversal row of the same amount dated today. A reversal cannot be reversed, and a transfer only once. */
  async reverse(actor: TransferActor, rawId: string, body: unknown): Promise<{ ok: true; id: number; reversalOf: number; hospitalId: number; amount: number; unsettled: number; replay: boolean }> {
    const id = parsePositiveInt(rawId);
    if (id === null) throw new NotFoundException({ error: 'not_found' });
    const parsed = parseReverseBody(body);
    if (!parsed.ok) throw new BadRequestException({ error: 'validation', errors: parsed.errors });
    const conn = await this.pool().getConnection();
    let key = '';
    try {
      const [first] = (await conn.query('SELECT id, hospital_id, kind, amount FROM gangnamunni_settlement_transfers WHERE id = ?', [id])) as any;
      const row = rowsOf(first)[0];
      if (!row) throw new NotFoundException({ error: 'not_found' });
      const hospitalId = Number(row.hospital_id);
      const amount = Number(row.amount);
      if (row.kind !== 'transfer') throw new UnprocessableEntityException({ error: 'validation', errors: { id: 'not_reversible' } });
      key = await this.lock(conn, hospitalId);
      const [done] = (await conn.query('SELECT id, reversal_of, request_id FROM gangnamunni_settlement_transfers WHERE reversal_of = ? OR request_id = ?', [id, parsed.requestId])) as any;
      for (const d of rowsOf(done)) {
        if (d.request_id === parsed.requestId && Number(d.reversal_of) === id) return { ok: true, id: Number(d.id), reversalOf: id, hospitalId, amount, unsettled: await this.unsettled(conn, hospitalId), replay: true };
      }
      if (rowsOf(done).some((d) => Number(d.reversal_of) === id)) throw new UnprocessableEntityException({ error: 'validation', errors: { id: 'already_reversed' } });
      if (rowsOf(done).length) throw new ConflictException({ error: 'conflict' });
      await conn.beginTransaction();
      try {
        const [ins] = (await conn.query(
          "INSERT INTO gangnamunni_settlement_transfers (hospital_id, kind, amount, transferred_on, memo, reversal_of, request_id, created_by, created_by_name) VALUES (?, 'reversal', ?, ?, ?, ?, ?, ?, ?)",
          [hospitalId, amount, seoulToday(), parsed.reason, id, parsed.requestId, actor.id, actor.name.slice(0, 191)])) as any;
        const due = await this.unsettled(conn, hospitalId);
        await conn.commit();
        this.log.log(`transfer reversed: admin=${actor.id} hospital=${hospitalId} transfer=${id} amount=${amount} reversal=${Number(ins?.insertId) || 0}`);
        return { ok: true, id: Number(ins?.insertId) || 0, reversalOf: id, hospitalId, amount, unsettled: due, replay: false };
      } catch (e) {
        await conn.rollback().catch(() => undefined);
        const err = e as { code?: string; errno?: number };
        if (err?.code === 'ER_DUP_ENTRY' || err?.errno === 1062) throw new UnprocessableEntityException({ error: 'validation', errors: { id: 'already_reversed' } });
        throw e;
      }
    } catch (e) { this.fail(e); } finally { await this.unlock(conn, key); }
  }
}
