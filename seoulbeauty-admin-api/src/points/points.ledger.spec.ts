import { amountOf, bookingAmount, configOf, earn, expiryDate, LedgerConn, LedgerPool, revokeEarn } from './points.ledger';

type Row = Record<string, unknown>;
const SETTINGS: Row[] = [
  { skey: 'schema_version', sval: '3' }, { skey: 'enabled', sval: '1' },
  { skey: 'signup_enabled', sval: '1' }, { skey: 'signup_point', sval: '1000' },
  { skey: 'review_enabled', sval: '1' }, { skey: 'review_default_point', sval: '500' },
  { skey: 'booking_enabled', sval: '1' }, { skey: 'booking_percent', sval: '1.5' },
  { skey: 'expire_days', sval: '365' }, { skey: 'v2_schema_version', sval: '1' },
];

/** A small in-memory stand-in for the ledger tables: it answers the statements the ledger functions send. */
function fakeDb(settings: Row[] = SETTINGS, opts: { lockBusy?: boolean; releaseFails?: boolean } = {}) {
  const ledger: Row[] = [];
  const lots: Row[] = [];
  const allocs: Row[] = [];
  const log: string[] = [];
  let nextId = 1;
  let destroyed = 0;
  let released = 0;
  const conn: LedgerConn = {
    async query(sql: string, v: unknown[] = []) {
      log.push(sql.replace(/\s+/g, ' ').trim());
      if (/GET_LOCK/.test(sql)) return [[{ acquired: opts.lockBusy ? 0 : 1 }]];
      if (/RELEASE_LOCK/.test(sql)) { if (opts.releaseFails) throw new Error('lost'); return [[{ r: 1 }]]; }
      if (/FROM gangnamunni_point_settings/.test(sql)) return [settings];
      if (/SELECT balance FROM gangnamunni_points/.test(sql)) {
        const mine = ledger.filter((r) => r.member_id === v[0]);
        return [mine.length ? [{ balance: mine[mine.length - 1].balance }] : []];
      }
      if (/SELECT id FROM gangnamunni_points WHERE reference_type/.test(sql)) {
        const type = /'earn_cancel'/.test(sql) ? 'earn_cancel' : 'earn';
        return [ledger.filter((r) => r.reference_type === v[0] && r.reference_id === v[1] && r.type === type).map((r) => ({ id: r.id }))];
      }
      if (/SELECT id, member_id, amount FROM gangnamunni_points/.test(sql)) {
        return [ledger.filter((r) => r.reference_type === v[0] && r.reference_id === v[1] && r.type === 'earn').map((r) => ({ id: r.id, member_id: r.member_id, amount: r.amount }))];
      }
      if (/^INSERT INTO gangnamunni_points/.test(sql)) {
        const type = /'earn_cancel'/.test(sql) ? 'earn_cancel' : 'earn';
        const args = v as unknown[];
        const row: Row = type === 'earn'
          ? { id: nextId++, member_id: args[0], type, amount: args[1], balance: args[2], reason: args[3], reference_type: args[4], reference_id: args[5], expires_at: args[6] }
          : { id: nextId++, member_id: args[0], type, amount: args[1], balance: args[2], reason: args[3], reference_type: args[4], reference_id: args[5], expires_at: null };
        if (ledger.some((r) => r.reference_type === row.reference_type && r.reference_id === row.reference_id && r.type === row.type)) {
          throw Object.assign(new Error('dup'), { code: 'ER_DUP_ENTRY', errno: 1062 });
        }
        ledger.push(row);
        return [{ insertId: row.id }];
      }
      if (/^INSERT INTO gangnamunni_point_lots/.test(sql)) {
        lots.push({ id: lots.length + 1, member_id: v[0], point_id: v[1], amount: v[2], remaining: v[3], expires_at: v[4] });
        return [{ insertId: lots.length }];
      }
      if (/FROM gangnamunni_point_lots WHERE member_id/.test(sql)) {
        const first = v[1];
        const open = lots.filter((l) => l.member_id === v[0] && Number(l.remaining) > 0)
          .sort((a, b) => Number(b.point_id === first) - Number(a.point_id === first) || String(a.expires_at ?? '9999').localeCompare(String(b.expires_at ?? '9999')) || Number(a.id) - Number(b.id));
        return [open.map((l) => ({ id: l.id, remaining: l.remaining }))];
      }
      if (/^UPDATE gangnamunni_point_lots SET remaining = remaining - \?/.test(sql)) {
        const lot = lots.find((l) => l.id === v[1]);
        if (!lot || Number(lot.remaining) < Number(v[2])) return [{ affectedRows: 0 }];
        lot.remaining = Number(lot.remaining) - Number(v[0]);
        return [{ affectedRows: 1 }];
      }
      if (/^INSERT INTO gangnamunni_point_lot_allocs/.test(sql)) { allocs.push({ point_id: v[0], lot_id: v[1], amount: v[2] }); return [{ insertId: allocs.length }]; }
      throw new Error(`unexpected statement: ${sql}`);
    },
    async beginTransaction() { log.push('BEGIN'); },
    async commit() { log.push('COMMIT'); },
    async rollback() { log.push('ROLLBACK'); },
    release() { released++; },
    destroy() { destroyed++; },
  };
  const pool: LedgerPool = { getConnection: async () => conn };
  return { pool, ledger, lots, allocs, log, stats: () => ({ destroyed, released }) };
}

describe('configOf and amounts', () => {
  it('reads the rules and falls back to the screen defaults', () => {
    const c = configOf(SETTINGS);
    expect(c).toMatchObject({ enabled: true, signupPoint: 1000, reviewPoint: 500, bookingPercent: 1.5, expireDays: 365, schemaOk: true, lots: true });
    const empty = configOf([]);
    expect(empty).toMatchObject({ enabled: false, signupEnabled: true, reviewEnabled: true, bookingEnabled: false, signupPoint: 0, schemaOk: false, lots: false });
  });
  it('counts the booking share in whole points rounded down', () => {
    expect(bookingAmount(100000, 1.5)).toBe(1500);
    expect(bookingAmount(333, 1)).toBe(3);
    expect(bookingAmount(100000, 1.1)).toBe(1100);
    expect(bookingAmount(0, 5)).toBe(0);
    expect(bookingAmount(50000, 0)).toBe(0);
    expect(bookingAmount(Number.NaN, 5)).toBe(0);
  });
  it('gives nothing while the program or the rule is off', () => {
    expect(amountOf({ ...configOf(SETTINGS), enabled: false }, 'review')).toBe(0);
    expect(amountOf({ ...configOf(SETTINGS), reviewEnabled: false }, 'review')).toBe(0);
    expect(amountOf(configOf(SETTINGS), 'signup')).toBe(1000);
    expect(amountOf(configOf(SETTINGS), 'booking', 200000)).toBe(3000);
  });
  it('counts the expiry day in Korea time', () => {
    expect(expiryDate(365, new Date('2026-11-30T16:00:00Z'))).toBe('2027-12-01');
    expect(expiryDate(0)).toBeNull();
    expect(expiryDate(-1)).toBeNull();
  });
});

describe('earn', () => {
  it('writes the ledger row and the lot once, and a repeat pays nothing', async () => {
    const db = fakeDb();
    const first = await earn(db.pool, { memberNo: 7, kind: 'review', refType: 'review', refId: 11, reason: 'review approved' });
    expect(first).toMatchObject({ status: 'awarded', amount: 500, balance: 500 });
    expect(db.ledger).toHaveLength(1);
    expect(db.lots[0]).toMatchObject({ member_id: 7, amount: 500, remaining: 500 });
    expect(db.ledger[0].expires_at).toEqual(expiryDate(365));
    const again = await earn(db.pool, { memberNo: 7, kind: 'review', refType: 'review', refId: 11, reason: 'review approved' });
    expect(again).toEqual({ status: 'skipped', reason: 'duplicate' });
    expect(db.ledger).toHaveLength(1);
    expect(db.log.filter((l) => l.startsWith('INSERT INTO gangnamunni_points'))).toHaveLength(1);
  });
  it('adds to the balance the member already has', async () => {
    const db = fakeDb();
    await earn(db.pool, { memberNo: 7, kind: 'signup', refType: 'signup', refId: 7, reason: 'sign-up' });
    const r = await earn(db.pool, { memberNo: 7, kind: 'booking', refType: 'booking', refId: 3, reason: 'booking', price: 100000 });
    expect(r).toMatchObject({ status: 'awarded', amount: 1500, balance: 2500 });
  });
  it('skips with the reason when the program is off, the amount is zero or the schema is old', async () => {
    const off = fakeDb(SETTINGS.map((s) => (s.skey === 'enabled' ? { ...s, sval: '0' } : s)));
    expect(await earn(off.pool, { memberNo: 7, kind: 'signup', refType: 'signup', refId: 7, reason: 'x' })).toEqual({ status: 'skipped', reason: 'disabled' });
    const zero = fakeDb();
    expect(await earn(zero.pool, { memberNo: 7, kind: 'booking', refType: 'booking', refId: 1, reason: 'x', price: 0 })).toEqual({ status: 'skipped', reason: 'zero' });
    const old = fakeDb(SETTINGS.map((s) => (s.skey === 'schema_version' ? { ...s, sval: '2' } : s)));
    expect(await earn(old.pool, { memberNo: 7, kind: 'signup', refType: 'signup', refId: 7, reason: 'x' })).toEqual({ status: 'skipped', reason: 'schema' });
    expect(off.ledger.length + zero.ledger.length + old.ledger.length).toBe(0);
  });
  it('writes no lot while the lot tables are not installed', async () => {
    const db = fakeDb(SETTINGS.filter((s) => s.skey !== 'v2_schema_version'));
    expect(await earn(db.pool, { memberNo: 7, kind: 'signup', refType: 'signup', refId: 7, reason: 'x' })).toMatchObject({ status: 'awarded' });
    expect(db.lots).toHaveLength(0);
  });
  it('reports busy when the member lock cannot be taken, and writes nothing', async () => {
    const db = fakeDb(SETTINGS, { lockBusy: true });
    expect(await earn(db.pool, { memberNo: 7, kind: 'signup', refType: 'signup', refId: 7, reason: 'x' })).toEqual({ status: 'failed', error: 'busy' });
    expect(db.ledger).toHaveLength(0);
  });
  it('rejects bad references without touching the database', async () => {
    const db = fakeDb();
    expect(await earn(db.pool, { memberNo: 0, kind: 'signup', refType: 'signup', refId: 1, reason: 'x' })).toEqual({ status: 'failed', error: 'invalid' });
    expect(await earn(db.pool, { memberNo: 5, kind: 'signup', refType: 'signup', refId: 0, reason: 'x' })).toEqual({ status: 'failed', error: 'invalid' });
    expect(db.log).toHaveLength(0);
  });
  it('drops a connection whose lock could not be released', async () => {
    const db = fakeDb(SETTINGS, { releaseFails: true });
    await earn(db.pool, { memberNo: 7, kind: 'signup', refType: 'signup', refId: 7, reason: 'x' });
    expect(db.stats().destroyed).toBe(1);
  });
  it('turns a database error into a failed result, never a throw', async () => {
    const pool: LedgerPool = { getConnection: async () => { throw new Error('down'); } };
    expect(await earn(pool, { memberNo: 7, kind: 'signup', refType: 'signup', refId: 7, reason: 'x' })).toEqual({ status: 'failed', error: 'error' });
  });
});

describe('revokeEarn', () => {
  it('takes back from the lot it came from, once', async () => {
    const db = fakeDb();
    await earn(db.pool, { memberNo: 7, kind: 'signup', refType: 'signup', refId: 7, reason: 'sign-up' });
    await earn(db.pool, { memberNo: 7, kind: 'review', refType: 'review', refId: 11, reason: 'review' });
    const r = await revokeEarn(db.pool, { refType: 'review', refId: 11, reason: 'review deleted' });
    expect(r).toMatchObject({ status: 'awarded', amount: 500, balance: 1000 });
    expect(db.ledger[2]).toMatchObject({ type: 'earn_cancel', amount: 500, balance: 1000 });
    expect(db.lots.find((l) => l.point_id === 2)?.remaining).toBe(0);
    expect(db.lots.find((l) => l.point_id === 1)?.remaining).toBe(1000);
    expect(await revokeEarn(db.pool, { refType: 'review', refId: 11, reason: 'again' })).toEqual({ status: 'skipped', reason: 'duplicate' });
    expect(db.ledger).toHaveLength(3);
  });
  it('lets the balance fall below zero when the points are already spent', async () => {
    const db = fakeDb();
    await earn(db.pool, { memberNo: 7, kind: 'review', refType: 'review', refId: 11, reason: 'review' });
    db.ledger.push({ id: 99, member_id: 7, type: 'use', amount: 500, balance: 0, reference_type: 'x', reference_id: 1 });
    db.lots[0].remaining = 0;
    const r = await revokeEarn(db.pool, { refType: 'review', refId: 11, reason: 'deleted' });
    expect(r).toMatchObject({ status: 'awarded', balance: -500 });
    expect(db.allocs).toHaveLength(0);
  });
  it('does nothing when nothing was given, and works while the program is off', async () => {
    const db = fakeDb();
    expect(await revokeEarn(db.pool, { refType: 'review', refId: 5, reason: 'x' })).toEqual({ status: 'skipped', reason: 'no_earn' });
    await earn(db.pool, { memberNo: 7, kind: 'review', refType: 'review', refId: 11, reason: 'review' });
    const off = SETTINGS.map((s) => (s.skey === 'enabled' ? { ...s, sval: '0' } : s));
    const db2 = fakeDb(off);
    db2.ledger.push(...db.ledger);
    db2.lots.push(...db.lots);
    expect(await revokeEarn(db2.pool, { refType: 'review', refId: 11, reason: 'deleted' })).toMatchObject({ status: 'awarded', balance: 0 });
  });
});
