import { Test } from '@nestjs/testing';
import { Global, INestApplication, Logger, Module } from '@nestjs/common';
import request from 'supertest';
import { AdminAuthModule } from '../admin-auth/admin-auth.module';
import { DB, DB_RW } from '../db/db.module';
import { PaymentsModule } from './payments.module';

const SUPER = 'PHPSESSID=super';
const HOSPITAL = 'PHPSESSID=hospital12';
const HEADERS = { 'Content-Type': 'application/json', 'X-Requested-With': 'admin-next' };
const admin = (role: string, hospitalId: number | null = null) => ({ id: 7, username: 'boss', name: '김관리', role, hospitalId });
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const rid = (n: number) => String(n).padStart(64, 'a').slice(-64).replace(/[^a-f0-9]/g, 'a');

type Row = { id: number; hospital_id: number; kind: string; amount: number; transferred_on: string; memo: string; reversal_of: number | null; request_id: string };

describe('admin API: settlement (B -> C transfers and the B list)', () => {
  let app: INestApplication;
  const realFetch = global.fetch;
  let ledger: Row[] = [];
  let net = 1000000;             // counted in B for hospital 12
  let events: string[] = [];
  let sqls: { sql: string; values: unknown[] }[] = [];
  let lockTaken = false;
  let pendingRows: Record<string, unknown>[] = [];
  let roSql: { sql: string; values: unknown[] }[] = [];

  const transferred = () => ledger.reduce((a, r) => a + (r.kind === 'transfer' ? r.amount : -r.amount), 0);
  const rwQuery = async (sql: string, values: unknown[] = []) => {
    sqls.push({ sql, values });
    if (/GET_LOCK/.test(sql)) return [[{ acquired: lockTaken ? 0 : 1 }]];
    if (/RELEASE_LOCK/.test(sql)) return [[{ r: 1 }]];
    if (/FROM gangnamunni_settlement_moves/.test(sql)) return [[{ v: net }]];
    if (/SUM\(CASE WHEN kind/.test(sql)) return [[{ v: transferred() }]];
    if (/WHERE request_id = \?/.test(sql)) return [ledger.filter((r) => r.request_id === values[0])];
    if (/WHERE id = \?/.test(sql)) return [ledger.filter((r) => r.id === values[0])];
    if (/WHERE reversal_of = \? OR request_id = \?/.test(sql)) return [ledger.filter((r) => r.reversal_of === values[0] || r.request_id === values[1])];
    if (/^INSERT INTO gangnamunni_settlement_transfers/.test(sql)) {
      const isRev = /'reversal'/.test(sql);
      const row: Row = isRev
        ? { id: ledger.length + 1, hospital_id: values[0] as number, kind: 'reversal', amount: values[1] as number, transferred_on: values[2] as string, memo: values[3] as string, reversal_of: values[4] as number, request_id: values[5] as string }
        : { id: ledger.length + 1, hospital_id: values[0] as number, kind: 'transfer', amount: values[1] as number, transferred_on: values[2] as string, memo: values[3] as string, reversal_of: null, request_id: values[4] as string };
      ledger.push(row);
      return [{ insertId: row.id, affectedRows: 1 }];
    }
    return [[]];
  };
  const rwStub = { get: () => ({ query: jest.fn(rwQuery), getConnection: async () => ({
    query: rwQuery, beginTransaction: async () => { events.push('BEGIN'); }, commit: async () => { events.push('COMMIT'); }, rollback: async () => { events.push('ROLLBACK'); }, release: () => { events.push('RELEASE'); }, destroy: () => { events.push('DESTROY'); },
  }) }) };
  const roStub = { query: jest.fn(async (sql: string, values: unknown[] = []) => { roSql.push({ sql, values }); return [pendingRows]; }) };

  beforeAll(() => {
    global.fetch = jest.fn(async (_u: any, init: any) => {
      const cookie = init?.headers?.cookie || '';
      const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
      if (cookie.includes('super')) return json({ loggedIn: true, admin: admin('super_admin') });
      if (cookie.includes('hospital12')) return json({ loggedIn: true, admin: admin('hospital_super_admin', 12) });
      return json({ loggedIn: false, admin: null });
    }) as any;
  });
  beforeEach(async () => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    Object.assign(process.env, { ADMIN_PANEL_ENABLED: '1', ADMIN_HOSPITALS_ENABLED: '1', ADMIN_PAYMENTS_ENABLED: '1', ADMIN_PAYMENTS_FEES: '1', ADMIN_SETTLEMENT: '1' });
    ledger = []; net = 1000000; events = []; sqls = []; lockTaken = false; roSql = [];
    pendingRows = [{ hospital_id: 12, hospital_name: 'Aura', paid: 1030000, fee: 30000, net: 1000000, transferred: 400000, last_on: '2026-11-20', payments: 3, unconfirmed: 1 }];
    @Global() @Module({ providers: [{ provide: DB, useValue: roStub }, { provide: DB_RW, useValue: rwStub }], exports: [DB, DB_RW] }) class TestDbModule {}
    const mod = await Test.createTestingModule({ imports: [TestDbModule, AdminAuthModule, PaymentsModule] }).compile();
    app = mod.createNestApplication();
    await app.init();
  });
  afterEach(async () => { await app.close(); jest.restoreAllMocks(); });
  afterAll(() => { global.fetch = realFetch; for (const k of ['ADMIN_PANEL_ENABLED', 'ADMIN_HOSPITALS_ENABLED', 'ADMIN_PAYMENTS_ENABLED', 'ADMIN_PAYMENTS_FEES', 'ADMIN_SETTLEMENT']) delete process.env[k]; });

  const post = (path: string, body: unknown, cookie?: string, headers: Record<string, string> = HEADERS) => {
    let r = request(app.getHttpServer()).post(path);
    if (cookie) r = r.set('Cookie', cookie);
    for (const [k, v] of Object.entries(headers)) r = r.set(k, v);
    return r.send(JSON.stringify(body));
  };
  const get = (path: string, cookie?: string) => { const r = request(app.getHttpServer()).get(path); return cookie ? r.set('Cookie', cookie) : r; };
  const transfer = (o: object = {}) => ({ hospitalId: 12, amount: 300000, transferredOn: today(), memo: 'Inicis', requestId: rid(1), ...o });
  const inserts = () => sqls.filter((c) => /^INSERT/.test(c.sql));

  it('ADMIN_SETTLEMENT off -> 404 on every route, nothing is read or written', async () => {
    process.env.ADMIN_SETTLEMENT = '0';
    expect((await get('/v1/settlement/pending', SUPER)).status).toBe(404);
    expect((await post('/v1/settlement/transfers', transfer(), SUPER)).status).toBe(404);
    expect((await post('/v1/settlement/transfers/1/reverse', { reason: 'x', requestId: rid(2) }, SUPER)).status).toBe(404);
    expect(sqls).toHaveLength(0); expect(roSql).toHaveLength(0);
  });
  it('writing: CSRF first, then sign-in (401), then only a super admin (403); a hospital account can never record', async () => {
    expect((await post('/v1/settlement/transfers', transfer(), SUPER, { 'Content-Type': 'application/json' })).body.error).toBe('csrf');
    expect((await post('/v1/settlement/transfers', transfer())).status).toBe(401);
    const h = await post('/v1/settlement/transfers', transfer(), HOSPITAL);
    expect(h.status).toBe(403); expect(h.body.error).toBe('forbidden');
    expect((await post('/v1/settlement/transfers/1/reverse', { reason: 'x', requestId: rid(2) }, HOSPITAL)).status).toBe(403);
    expect(sqls).toHaveLength(0);
  });
  it('a super admin records a transfer: one parameterised INSERT inside the hospital lock and a transaction, the balance goes down', async () => {
    const r = await post('/v1/settlement/transfers', transfer(), SUPER);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ok: true, id: 1, hospitalId: 12, amount: 300000, unsettled: 700000, replay: false });
    expect(inserts()).toHaveLength(1);
    expect(inserts()[0].values).toEqual([12, 300000, today(), 'Inicis', rid(1), 7, '김관리']);
    expect(sqls[0]).toMatchObject({ sql: expect.stringMatching(/GET_LOCK/), values: ['settlement_transfer_12'] });
    expect(sqls.some((c) => /RELEASE_LOCK/.test(c.sql))).toBe(true);
    expect(events).toEqual(['BEGIN', 'COMMIT', 'RELEASE']);
  });
  it('a transfer larger than what is still due is refused (422 exceeds_unsettled) and nothing is written', async () => {
    await post('/v1/settlement/transfers', transfer({ amount: 900000 }), SUPER);
    events = [];
    const r = await post('/v1/settlement/transfers', transfer({ amount: 100001, requestId: rid(3) }), SUPER);
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({ error: 'validation', errors: { amount: 'exceeds_unsettled' }, unsettled: 100000 });
    expect(inserts()).toHaveLength(1);
    expect(events).toContain('ROLLBACK');
    expect((await post('/v1/settlement/transfers', transfer({ amount: 100000, requestId: rid(4) }), SUPER)).body.unsettled).toBe(0);
    expect((await post('/v1/settlement/transfers', transfer({ amount: 1, requestId: rid(5) }), SUPER)).status).toBe(422);
  });
  it('the same attempt sent twice is recorded once (replay), a different payload under the same id is a 409', async () => {
    await post('/v1/settlement/transfers', transfer(), SUPER);
    const again = await post('/v1/settlement/transfers', transfer(), SUPER);
    expect(again.status).toBe(200); expect(again.body).toMatchObject({ id: 1, replay: true, unsettled: 700000 });
    expect(inserts()).toHaveLength(1);
    const other = await post('/v1/settlement/transfers', transfer({ amount: 5 }), SUPER);
    expect(other.status).toBe(409); expect(other.body.error).toBe('conflict');
  });
  it('another entry for the same hospital is running -> 409 busy, nothing is read or written', async () => {
    lockTaken = true;
    const r = await post('/v1/settlement/transfers', transfer(), SUPER);
    expect(r.status).toBe(409); expect(r.body.error).toBe('busy');
    expect(inserts()).toHaveLength(0);
  });
  it('bad bodies are 400 with the field named: future date, zero amount, no request id, unknown field', async () => {
    const r = await post('/v1/settlement/transfers', { hospitalId: 12, amount: 0, transferredOn: '2999-01-01', extra: 1 }, SUPER);
    expect(r.status).toBe(400);
    expect(r.body.errors).toEqual({ extra: 'unknown_field', amount: 'invalid', transferredOn: 'out_of_range', requestId: 'invalid' });
    expect(sqls).toHaveLength(0);
  });
  it('reversal: adds a reversal row of the same amount dated today, the balance goes back up; the transfer stays', async () => {
    await post('/v1/settlement/transfers', transfer(), SUPER);
    const r = await post('/v1/settlement/transfers/1/reverse', { reason: 'Wrong amount', requestId: rid(9) }, SUPER);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ok: true, id: 2, reversalOf: 1, hospitalId: 12, amount: 300000, unsettled: 1000000, replay: false });
    expect(ledger.map((x) => x.kind)).toEqual(['transfer', 'reversal']);
    expect(ledger[1]).toMatchObject({ amount: 300000, transferred_on: today(), memo: 'Wrong amount', reversal_of: 1 });
  });
  it('a transfer is reversed only once; the same reversal sent twice is a replay; a reversal cannot be reversed; a missing one is 404', async () => {
    await post('/v1/settlement/transfers', transfer(), SUPER);
    await post('/v1/settlement/transfers/1/reverse', { reason: 'Wrong amount', requestId: rid(9) }, SUPER);
    const replay = await post('/v1/settlement/transfers/1/reverse', { reason: 'Wrong amount', requestId: rid(9) }, SUPER);
    expect(replay.body).toMatchObject({ replay: true, id: 2 });
    const twice = await post('/v1/settlement/transfers/1/reverse', { reason: 'again', requestId: rid(10) }, SUPER);
    expect(twice.status).toBe(422); expect(twice.body.errors).toEqual({ id: 'already_reversed' });
    const ofRev = await post('/v1/settlement/transfers/2/reverse', { reason: 'x', requestId: rid(11) }, SUPER);
    expect(ofRev.status).toBe(422); expect(ofRev.body.errors).toEqual({ id: 'not_reversible' });
    expect((await post('/v1/settlement/transfers/99/reverse', { reason: 'x', requestId: rid(12) }, SUPER)).status).toBe(404);
    expect((await post('/v1/settlement/transfers/abc/reverse', { reason: 'x', requestId: rid(12) }, SUPER)).status).toBe(404);
    expect((await post('/v1/settlement/transfers/1/reverse', { requestId: rid(13) }, SUPER)).status).toBe(400);
    expect(ledger).toHaveLength(2);
  });
  it('B list: 401 without a session; the answer carries totals over every hospital, counts, rows, status and the unconfirmed count', async () => {
    expect((await get('/v1/settlement/pending')).status).toBe(401);
    const r = await get('/v1/settlement/pending?from=2026-11-01&to=2026-11-30', SUPER);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ from: '2026-11-01', to: '2026-11-30', filter: 'balance', truncated: false, counts: { withBalance: 1, all: 1 } });
    expect(r.body.totals).toMatchObject({ paid: 1030000, fee: 30000, net: 1000000, transferred: 400000, unsettled: 600000, unconfirmed: 1 });
    expect(r.body.hospitals[0]).toMatchObject({ hospitalId: 12, hospitalName: 'Aura', unsettled: 600000, status: 'partly_settled', lastCountedOn: '2026-11-20' });
    expect(roSql[0].values).toEqual([ '2026-11-01', '2026-11-30', '2026-11-01', '2026-11-30', 501]);
  });
  it('B list: a hospital account is cut to its own hospital in both halves of the query; a bad query is 400', async () => {
    const r = await get('/v1/settlement/pending?hospital_id=99', HOSPITAL);
    expect(r.status).toBe(200);
    expect(roSql[0].values).toEqual([12, 99, 12, 99, 501]);
    expect((await get('/v1/settlement/pending?from=2026-11-01', SUPER)).status).toBe(400);
    expect((await get('/v1/settlement/pending?sort=oops', SUPER)).status).toBe(400);
  });
});
