// Earning and taking back points on the shared ledger (gangnamunni_points) and its lots. Plain functions over a pool, so the same rules run
// wherever a member earns something. One member is changed at a time (advisory lock pts_<member>) inside one transaction.

export const POINTS_SCHEMA_VERSION = 3;
const MAX_BALANCE = 2_147_483_647;
const LOCK_SECONDS = 5;

export type Kind = 'signup' | 'review' | 'booking';

export interface LedgerConn {
  query(sql: string, values?: unknown[]): Promise<any>;
  beginTransaction(): Promise<void>;
  commit(): Promise<void>;
  rollback(): Promise<void>;
  release(): void;
  /** Drops the connection instead of returning it to the pool (used when the member lock could not be released). */
  destroy?(): void;
}
export interface LedgerPool { getConnection(): Promise<LedgerConn> }

export interface PointsConfig {
  enabled: boolean;
  signupEnabled: boolean; reviewEnabled: boolean; bookingEnabled: boolean;
  signupPoint: number; reviewPoint: number; bookingPercent: number;
  expireDays: number;
  /** The ledger table has every column this code writes. */
  schemaOk: boolean;
  /** The lot tables exist, so every credit and debit is also kept per lot. */
  lots: boolean;
}

export type Award =
  | { status: 'awarded'; amount: number; balance: number; pointId: number }
  | { status: 'skipped'; reason: 'disabled' | 'zero' | 'duplicate' | 'schema' | 'no_earn' }
  | { status: 'failed'; error: 'busy' | 'too_large' | 'invalid' | 'error' };

const rowsOf = (res: unknown): Record<string, unknown>[] => (Array.isArray(res) && Array.isArray(res[0]) ? (res[0] as Record<string, unknown>[]) : []);
const num = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

/** The settings rows as the rules this code needs. A missing row takes the same default the settings screen shows. */
export function configOf(rows: Record<string, unknown>[]): PointsConfig {
  const kv: Record<string, string> = {};
  for (const r of rows) kv[String(r.skey ?? '')] = String(r.sval ?? '');
  const n = (k: string, d: number): number => (k in kv && Number.isFinite(Number(kv[k])) ? Number(kv[k]) : d);
  return {
    enabled: n('enabled', 0) === 1,
    signupEnabled: n('signup_enabled', 1) === 1, reviewEnabled: n('review_enabled', 1) === 1, bookingEnabled: n('booking_enabled', 0) === 1,
    signupPoint: Math.max(0, Math.trunc(n('signup_point', 0))), reviewPoint: Math.max(0, Math.trunc(n('review_default_point', 0))),
    bookingPercent: Math.min(100, Math.max(0, n('booking_percent', 0))),
    expireDays: Math.max(0, Math.trunc(n('expire_days', 0))),
    schemaOk: n('schema_version', 0) >= POINTS_SCHEMA_VERSION,
    lots: n('v2_schema_version', 0) >= 1,
  };
}

/** A share of the price, whole points, rounded down. The percent has at most one decimal, so it is counted in tenths. */
export const bookingAmount = (price: number, percent: number): number => {
  if (!Number.isFinite(price) || !Number.isFinite(percent) || price <= 0 || percent <= 0) return 0;
  return Math.floor((Math.trunc(price) * Math.round(percent * 10)) / 1000);
};

/** When a credit expires: today (Korea time) plus `days`, as YYYY-MM-DD; 0 means never. */
export function expiryDate(days: number, now: Date = new Date()): string | null {
  if (!Number.isInteger(days) || days <= 0) return null;
  return new Date(now.getTime() + 9 * 3600_000 + days * 86_400_000).toISOString().slice(0, 10);
}

export function amountOf(cfg: PointsConfig, kind: Kind, price = 0): number {
  if (!cfg.enabled) return 0;
  if (kind === 'signup') return cfg.signupEnabled ? cfg.signupPoint : 0;
  if (kind === 'review') return cfg.reviewEnabled ? cfg.reviewPoint : 0;
  return cfg.bookingEnabled ? bookingAmount(price, cfg.bookingPercent) : 0;
}

async function readConfig(conn: LedgerConn): Promise<PointsConfig> {
  return configOf(rowsOf(await conn.query('SELECT skey, sval FROM gangnamunni_point_settings')));
}

/** Runs `fn` for one member: the member lock, one transaction, the lock and the connection always given back. */
async function forMember<T>(pool: LedgerPool, memberNo: number, fn: (conn: LedgerConn) => Promise<T>): Promise<T | { busy: true }> {
  const conn = await pool.getConnection();
  const lock = `pts_${memberNo}`;
  let held = false;
  try {
    const got = rowsOf(await conn.query('SELECT GET_LOCK(?, ?) AS acquired', [lock, LOCK_SECONDS]))[0];
    if (num(got?.acquired) !== 1) return { busy: true };
    held = true;
    await conn.beginTransaction();
    try {
      const out = await fn(conn);
      await conn.commit();
      return out;
    } catch (e) {
      await conn.rollback().catch(() => undefined);
      throw e;
    }
  } finally {
    let freed = true;
    if (held) await conn.query('SELECT RELEASE_LOCK(?)', [lock]).catch(() => { freed = false; });
    if (freed) conn.release();
    else conn.destroy?.();
  }
}

const balanceOf = async (conn: LedgerConn, memberNo: number): Promise<number> =>
  num(rowsOf(await conn.query('SELECT balance FROM gangnamunni_points WHERE member_id = ? ORDER BY id DESC LIMIT 1', [memberNo]))[0]?.balance);

const isDuplicate = (e: unknown): boolean => (e as { code?: string; errno?: number })?.code === 'ER_DUP_ENTRY' || (e as { errno?: number })?.errno === 1062;

/**
 * Gives a member the points a rule is worth (`kind`), once per (refType, refId). Nothing is given while the program or the rule is off,
 * the amount is zero, or the same reference was already paid. A failure is reported, never thrown: the caller's own work has already happened.
 */
export async function earn(pool: LedgerPool, input: { memberNo: number; kind: Kind; refType: string; refId: number; reason: string; price?: number }): Promise<Award> {
  if (!Number.isInteger(input.memberNo) || input.memberNo <= 0 || !Number.isInteger(input.refId) || input.refId <= 0) return { status: 'failed', error: 'invalid' };
  try {
    const probe = await pool.getConnection();
    let cfg: PointsConfig;
    try { cfg = await readConfig(probe); } finally { probe.release(); }
    if (!cfg.schemaOk) return { status: 'skipped', reason: 'schema' };
    const amount = amountOf(cfg, input.kind, input.price);
    if (amount <= 0) return { status: 'skipped', reason: cfg.enabled ? 'zero' : 'disabled' };
    const expiresAt = expiryDate(cfg.expireDays);

    const out = await forMember<Award>(pool, input.memberNo, async (conn) => {
      const dup = rowsOf(await conn.query("SELECT id FROM gangnamunni_points WHERE reference_type = ? AND reference_id = ? AND type = 'earn' LIMIT 1", [input.refType, input.refId]))[0];
      if (dup) return { status: 'skipped', reason: 'duplicate' };
      const before = await balanceOf(conn, input.memberNo);
      const after = before + amount;
      if (after > MAX_BALANCE) return { status: 'failed', error: 'too_large' };
      let res: any;
      try {
        res = await conn.query(
          "INSERT INTO gangnamunni_points (member_id, type, amount, balance, reason, reference_type, reference_id, expires_at) VALUES (?, 'earn', ?, ?, ?, ?, ?, ?)",
          [input.memberNo, amount, after, input.reason.slice(0, 200), input.refType, input.refId, expiresAt],
        );
      } catch (e) {
        if (isDuplicate(e)) return { status: 'skipped', reason: 'duplicate' };
        throw e;
      }
      const pointId = num(res?.[0]?.insertId);
      if (pointId <= 0) return { status: 'failed', error: 'error' };
      if (cfg.lots) {
        const gain = Math.max(0, after) - Math.max(0, before);
        await conn.query('INSERT INTO gangnamunni_point_lots (member_id, point_id, amount, remaining, expires_at) VALUES (?, ?, ?, ?, ?)', [input.memberNo, pointId, amount, gain, expiresAt]);
      }
      return { status: 'awarded', amount, balance: after, pointId };
    });
    return 'busy' in out ? { status: 'failed', error: 'busy' } : out;
  } catch {
    return { status: 'failed', error: 'error' };
  }
}

/**
 * Takes back what (refType, refId) once gave. The member may end below zero (a later credit makes it up); the lots lose first from the lot
 * the points came from. Runs while the program is off too: taking back never depends on the switches. Once per reference.
 */
export async function revokeEarn(pool: LedgerPool, input: { refType: string; refId: number; reason: string }): Promise<Award> {
  if (!Number.isInteger(input.refId) || input.refId <= 0) return { status: 'failed', error: 'invalid' };
  try {
    const probe = await pool.getConnection();
    let given: Record<string, unknown> | undefined;
    let cfg: PointsConfig;
    try {
      cfg = await readConfig(probe);
      given = rowsOf(await probe.query("SELECT id, member_id, amount FROM gangnamunni_points WHERE reference_type = ? AND reference_id = ? AND type = 'earn' LIMIT 1", [input.refType, input.refId]))[0];
    } finally { probe.release(); }
    if (!cfg.schemaOk) return { status: 'skipped', reason: 'schema' };
    if (!given || num(given.amount) <= 0) return { status: 'skipped', reason: 'no_earn' };
    const memberNo = num(given.member_id);
    const amount = num(given.amount);
    const earnPointId = num(given.id);

    const out = await forMember<Award>(pool, memberNo, async (conn) => {
      const done = rowsOf(await conn.query("SELECT id FROM gangnamunni_points WHERE reference_type = ? AND reference_id = ? AND type = 'earn_cancel' LIMIT 1", [input.refType, input.refId]))[0];
      if (done) return { status: 'skipped', reason: 'duplicate' };
      const before = await balanceOf(conn, memberNo);
      const after = before - amount;
      let res: any;
      try {
        res = await conn.query(
          "INSERT INTO gangnamunni_points (member_id, type, amount, balance, reason, reference_type, reference_id, expires_at) VALUES (?, 'earn_cancel', ?, ?, ?, ?, ?, NULL)",
          [memberNo, amount, after, input.reason.slice(0, 200), input.refType, input.refId],
        );
      } catch (e) {
        if (isDuplicate(e)) return { status: 'skipped', reason: 'duplicate' };
        throw e;
      }
      const pointId = num(res?.[0]?.insertId);
      if (pointId <= 0) return { status: 'failed', error: 'error' };
      if (cfg.lots) await debitLots(conn, memberNo, pointId, Math.max(0, before) - Math.max(0, after), earnPointId);
      return { status: 'awarded', amount, balance: after, pointId };
    });
    return 'busy' in out ? { status: 'failed', error: 'busy' } : out;
  } catch {
    return { status: 'failed', error: 'error' };
  }
}

/** Takes `left` points out of the member's lots: the lot of `firstPointId` first, then the ones that expire soonest. */
async function debitLots(conn: LedgerConn, memberNo: number, pointId: number, left: number, firstPointId: number): Promise<void> {
  if (left <= 0) return;
  const lots = rowsOf(await conn.query(
    `SELECT id, remaining FROM gangnamunni_point_lots WHERE member_id = ? AND remaining > 0
     ORDER BY (point_id = ?) DESC, (expires_at IS NULL), expires_at, id FOR UPDATE`, [memberNo, firstPointId],
  ));
  for (const lot of lots) {
    if (left <= 0) break;
    const take = Math.min(left, num(lot.remaining));
    const up = await conn.query('UPDATE gangnamunni_point_lots SET remaining = remaining - ? WHERE id = ? AND remaining >= ?', [take, num(lot.id), take]);
    if (num(up?.[0]?.affectedRows) !== 1) continue;
    await conn.query('INSERT INTO gangnamunni_point_lot_allocs (point_id, lot_id, amount) VALUES (?, ?, ?)', [pointId, num(lot.id), take]);
    left -= take;
  }
}
