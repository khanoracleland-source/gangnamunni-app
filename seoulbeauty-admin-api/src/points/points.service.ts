import { BadRequestException, ConflictException, HttpException, Inject, Injectable, Logger, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { DB, Db, DB_RW, RwConnection, RwDb, RwDbProvider } from '../db/db.module';
import { num } from '../hospitals/hospitals.logic';
import {
  buildGrants, buildLedger, buildMemberPick, buildSettings, buildTop, expiryOf, grantCountQuery, grantListQuery, ledgerCountQuery, ledgerListQuery, memberPickQuery, Paging, planGrant, planSettings, planV2,
  POINTS_SCHEMA_VERSION, settingsQuery, topQuery,
} from './points.logic';

type Row = Record<string, unknown>;
export interface PointsActor { id: number; username: string; role: string; ip: string }

/** Database problems that mean "the database user or its tables cannot be used right now" rather than a bug. */
const UNAVAILABLE_CODES = [
  'ER_ACCESS_DENIED_ERROR', 'ER_DBACCESS_DENIED_ERROR', 'ER_TABLEACCESS_DENIED_ERROR', 'ER_COLUMNACCESS_DENIED_ERROR', 'ER_BAD_FIELD_ERROR', 'ER_NO_SUCH_TABLE',
  'ER_CON_COUNT_ERROR', 'ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'EHOSTUNREACH', 'PROTOCOL_CONNECTION_LOST',
];
const UNAVAILABLE_ERRNO = [1044, 1045, 1054, 1142, 1143, 1146, 1040];
const rowsOf = (r: unknown): Row[] => (Array.isArray(r) ? (r as Row[]) : []);
const TOP_LIMIT = 20;
/** The balance column is a 32-bit integer. */
const MAX_BALANCE = 2_147_483_647;

/**
 * The points page: settings, the ledger, the balance ranking and the journal of manual grants (read side), and saving settings and
 * granting / taking points by hand (write side).
 * A manual change follows the PHP ledger rules (includes/points_ledger.php): the same per-member advisory lock `pts_<mb_no>` (so the PHP
 * admin and this one can never write the same member at once), the balance column of the last row as the balance, a deduction never goes
 * below zero, the expiry of a credit from the v2 rule or the basic setting, and the lots of the v2 schema kept in step. The ledger row and
 * the journal row are written in ONE transaction: without the journal row there is no change either.
 */
@Injectable()
export class PointsService {
  private readonly log = new Logger('Points');

  constructor(@Inject(DB) private readonly ro: Db, @Inject(DB_RW) private readonly rw: RwDbProvider) {}

  // ---- read side ----------------------------------------------------------------------------------------------

  private async read(sql: string, values: unknown[]): Promise<Row[]> {
    try {
      const [rows] = (await this.ro.query(sql, values)) as any;
      return rowsOf(rows);
    } catch (e) {
      const err = e as { code?: string; errno?: number; message?: string };
      if (UNAVAILABLE_CODES.includes(err?.code || '') || UNAVAILABLE_ERRNO.includes(err?.errno || 0)) {
        this.log.warn(`points tables unavailable: ${err.code}`);
        throw new ServiceUnavailableException({ error: 'points_unavailable' });
      }
      throw e;
    }
  }
  private async count(q: { sql: string; values: unknown[] }): Promise<number> {
    const r = await this.read(q.sql, q.values);
    return num(r[0]?.cnt);
  }

  async settings() {
    const q = settingsQuery();
    const out = buildSettings(await this.read(q.sql, q.values));
    // Same as the PHP page: an older point schema is not used, the migration has to run first.
    if (out.schemaVersion < POINTS_SCHEMA_VERSION) throw new ServiceUnavailableException({ error: 'points_schema_outdated' });
    return out;
  }

  async ledger(p: Paging) {
    const [total, rows] = await Promise.all([this.count(ledgerCountQuery()), (() => { const q = ledgerListQuery(p); return this.read(q.sql, q.values); })()]);
    return buildLedger(p, total, rows);
  }

  /** Up to a few members matching what the admin typed in the grant dialog; empty text finds nobody. */
  async pickMembers(text: string) {
    const q = text.trim();
    if (q === '') return { items: [] };
    const query = memberPickQuery(q);
    return { items: buildMemberPick(await this.read(query.sql, query.values)) };
  }

  async top() {
    const q = topQuery(TOP_LIMIT);
    return { items: buildTop(await this.read(q.sql, q.values)) };
  }

  async grants(p: Paging, member: string) {
    const [total, rows] = await Promise.all([this.count(grantCountQuery(member)), (() => { const q = grantListQuery(member, p); return this.read(q.sql, q.values); })()]);
    return buildGrants(p, total, rows);
  }

  // ---- write side ---------------------------------------------------------------------------------------------

  private pool(): RwDb {
    const pool = this.rw.get();
    if (!pool) {
      this.log.warn('write pool not configured (DB_RW_USER is empty)');
      throw new ServiceUnavailableException({ error: 'write_unavailable' });
    }
    return pool;
  }

  private async guarded<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof HttpException) throw e;
      const err = e as { code?: string; errno?: number; message?: string };
      if (UNAVAILABLE_CODES.includes(err?.code || '') || UNAVAILABLE_ERRNO.includes(err?.errno || 0)) {
        this.log.warn(`write database unavailable: ${err.code} ${String(err.message || '').slice(0, 200)}`);
        throw new ServiceUnavailableException({ error: 'write_unavailable' });
      }
      if (['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT'].includes(err?.code || '') || [1205, 1213].includes(err?.errno || 0)) {
        this.log.warn(`points write busy: ${err.code}`);
        throw new ServiceUnavailableException({ error: 'busy' });
      }
      throw e;
    }
  }

  private async transaction<T>(fn: (conn: RwConnection) => Promise<T>): Promise<T> {
    const conn = await this.pool().getConnection();
    try {
      await conn.beginTransaction();
      const out = await fn(conn);
      await conn.commit();
      return out;
    } catch (e) {
      await conn.rollback().catch(() => undefined);
      throw e;
    } finally {
      conn.release();
    }
  }

  private async upsert(conn: RwConnection, pairs: Record<string, string>): Promise<void> {
    for (const [k, v] of Object.entries(pairs)) {
      await conn.query('INSERT INTO gangnamunni_point_settings (skey, sval) VALUES (?, ?) ON DUPLICATE KEY UPDATE sval = VALUES(sval)', [k, v]);
    }
  }

  /** Saves the basic settings. 400 invalid, 503 write side unavailable. */
  async saveSettings(actor: PointsActor, body: unknown) {
    const planned = planSettings(body);
    if (!planned.ok) throw new BadRequestException({ error: 'invalid', fields: planned.errors });
    await this.guarded(() => this.transaction((conn) => this.upsert(conn, planned.pairs)));
    this.log.log(`points settings: admin=${actor.id} scope=basic keys=${Object.keys(planned.pairs).length}`);
    return this.settings();
  }

  /** Saves the v2 settings. While the lots are not rebuilt the expire job and the point use are saved off. 400 invalid, 409 v2_not_ready, 503. */
  async saveV2(actor: PointsActor, body: unknown) {
    const current = await this.settings();
    if (!current.v2Schema) throw new ConflictException({ error: 'v2_not_ready' });
    const planned = planV2(body, current.lotsReady);
    if (!planned.ok) throw new BadRequestException({ error: 'invalid', fields: planned.errors });
    await this.guarded(() => this.transaction((conn) => this.upsert(conn, planned.pairs)));
    this.log.log(`points settings: admin=${actor.id} scope=v2 keys=${Object.keys(planned.pairs).length}`);
    return this.settings();
  }

  /**
   * Adds points to or takes points from one member and journals who did it and why. The member is a login id or a member number.
   * 400 invalid (the reason is required), 422 member_not_found (a 404 would look like a missing page), 409 insufficient (carries the current balance), 503 write side unavailable / busy.
   */
  async grant(actor: PointsActor, body: unknown): Promise<{ ok: true; balance: number; pointId: number }> {
    const planned = planGrant(body);
    if (!planned.ok) throw new BadRequestException({ error: 'invalid', fields: planned.errors });
    const { member, direction, amount, reason } = planned.plan;
    const conn = await this.guarded(() => this.pool().getConnection());
    let lock = '';
    try {
      const done = await this.guarded(async () => {
        const memberRow = await this.findMember(conn, member);
        if (!memberRow) throw new UnprocessableEntityException({ error: 'member_not_found' });
        const no = num(memberRow.mb_no);
        lock = `pts_${no}`;
        const [got] = (await conn.query('SELECT GET_LOCK(?, 5) AS acquired', [lock])) as any;
        if (Number(rowsOf(got)[0]?.acquired) !== 1) { lock = ''; throw new ServiceUnavailableException({ error: 'busy' }); }
        await conn.beginTransaction();
        try {
          const out = await this.apply(conn, actor, { no, mbId: String(memberRow.mb_id ?? '') }, direction, amount, reason);
          await conn.commit();
          return out;
        } catch (e) {
          await conn.rollback().catch(() => undefined);
          throw e;
        }
      });
      // Member number and amounts only; the reason is in the journal, not in the log.
      this.log.log(`points grant: admin=${actor.id} member=${done.no} direction=${direction} amount=${amount} point=${done.pointId}`);
      return { ok: true, balance: done.balance, pointId: done.pointId };
    } finally {
      let freed = true;
      if (lock) await conn.query('SELECT RELEASE_LOCK(?)', [lock]).catch(() => { freed = false; });
      // A lock that could not be released stays on its connection: drop the connection instead of handing it back to the pool.
      if (freed) conn.release();
      else conn.destroy?.();
    }
  }

  /** A number is a member number when such a member exists, else a login id (the PHP rule). */
  private async findMember(conn: RwConnection, ref: string): Promise<Row | null> {
    if (/^\d{1,10}$/.test(ref)) {
      const [byNo] = (await conn.query('SELECT mb_no, mb_id FROM g5_member WHERE mb_no = ? LIMIT 1', [Number(ref)])) as any;
      if (rowsOf(byNo)[0]) return rowsOf(byNo)[0];
    }
    const [byId] = (await conn.query('SELECT mb_no, mb_id FROM g5_member WHERE mb_id = ? LIMIT 1', [ref])) as any;
    return rowsOf(byId)[0] ?? null;
  }

  private async setting(conn: RwConnection, key: string): Promise<string | null> {
    const [rows] = (await conn.query('SELECT sval FROM gangnamunni_point_settings WHERE skey = ? LIMIT 1', [key])) as any;
    const r = rowsOf(rows)[0];
    return r ? String(r.sval) : null;
  }

  /** The ledger row, the lots and the journal row of one change; runs inside the transaction and the member lock. */
  private async apply(
    conn: RwConnection, actor: PointsActor, member: { no: number; mbId: string }, direction: 'add' | 'sub', amount: number, reason: string,
  ): Promise<{ no: number; balance: number; pointId: number }> {
    const version = Number((await this.setting(conn, 'schema_version')) ?? 0);
    if (version < POINTS_SCHEMA_VERSION) throw new ServiceUnavailableException({ error: 'points_schema_outdated' });
    const [last] = (await conn.query('SELECT balance FROM gangnamunni_points WHERE member_id = ? ORDER BY id DESC LIMIT 1', [member.no])) as any;
    const before = num(rowsOf(last)[0]?.balance);
    if (direction === 'sub' && amount > before) throw new ConflictException({ error: 'insufficient', balance: before });
    const after = direction === 'add' ? before + amount : before - amount;
    if (after > MAX_BALANCE) throw new ConflictException({ error: 'balance_too_large' });
    const type = direction === 'add' ? 'admin_add' : 'admin_sub';

    let expiresAt: string | null = null;
    if (direction === 'add') {
      const policy = (await this.setting(conn, 'enabled')) === '1' && (await this.setting(conn, 'v2_schema_version')) !== null && Number(await this.setting(conn, 'v2_schema_version')) >= 1
        && (await this.setting(conn, 'v2_policy_enabled')) === '1';
      expiresAt = expiryOf(Number((await this.setting(conn, policy ? 'v2_expire_days' : 'expire_days')) ?? (policy ? 90 : 0)));
    }
    const [ins] = (await conn.query(
      'INSERT INTO gangnamunni_points (member_id, type, amount, balance, reason, reference_type, reference_id, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [member.no, type, amount, after, reason, 'admin', null, expiresAt],
    )) as any;
    const pointId = Number(ins?.insertId) || 0;
    if (pointId <= 0) throw new ServiceUnavailableException({ error: 'write_unavailable' });

    if (Number((await this.setting(conn, 'v2_schema_version')) ?? 0) >= 1) await this.applyLots(conn, member.no, pointId, direction, before, after, expiresAt);

    await conn.query(
      `INSERT INTO gangnamunni_point_admin_audit (admin_id, admin_username, admin_role, member_no, member_id, direction, amount, reason, point_id, balance_before, balance_after, ip)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [actor.id, actor.username.slice(0, 191), actor.role.slice(0, 50), member.no, member.mbId.slice(0, 30), direction, amount, reason, pointId, before, after, actor.ip.slice(0, 45)],
    );
    return { no: member.no, balance: after, pointId };
  }

  /** v2 lots, same rule as points_lots_apply: a credit opens a lot; a debit takes from the lots that expire first. A lot that cannot be written stops the whole change. */
  private async applyLots(conn: RwConnection, no: number, pointId: number, direction: 'add' | 'sub', before: number, after: number, expiresAt: string | null): Promise<void> {
    if (direction === 'add') {
      const gain = Math.max(0, after) - Math.max(0, before);
      await conn.query('INSERT INTO gangnamunni_point_lots (member_id, point_id, amount, remaining, expires_at) VALUES (?, ?, ?, ?, ?)', [no, pointId, Math.abs(after - before), gain, expiresAt]);
      return;
    }
    let left = Math.max(0, before) - Math.max(0, after);
    if (left <= 0) return;
    const [lots] = (await conn.query(
      'SELECT id, remaining FROM gangnamunni_point_lots WHERE member_id = ? AND remaining > 0 ORDER BY (expires_at IS NULL), expires_at, id FOR UPDATE', [no],
    )) as any;
    for (const lot of rowsOf(lots)) {
      if (left <= 0) break;
      const take = Math.min(left, num(lot.remaining));
      const [up] = (await conn.query('UPDATE gangnamunni_point_lots SET remaining = remaining - ? WHERE id = ? AND remaining >= ?', [take, num(lot.id), take])) as any;
      if (Number(up?.affectedRows) !== 1) continue;
      await conn.query('INSERT INTO gangnamunni_point_lot_allocs (point_id, lot_id, amount) VALUES (?, ?, ?)', [pointId, num(lot.id), take]);
      left -= take;
    }
    // Same as the PHP ledger: points the lots do not cover are logged (the backfill fixes them), the deduction itself stands.
    if (left > 0) this.log.warn(`points lots: member ${no} ${left}P not covered by lots (run the backfill)`);
  }
}
