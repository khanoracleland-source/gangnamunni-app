import { Test } from '@nestjs/testing';
import { Global, INestApplication, Module } from '@nestjs/common';
import request from 'supertest';
import { AdminAuthModule } from '../admin-auth/admin-auth.module';
import { MeModule } from '../me/me.module';
import { DB, DB_RW } from '../db/db.module';
import { PointsModule } from './points.module';

const SUPER = 'PHPSESSID=super';
const HOSPITAL = 'PHPSESSID=hospital12';
const admin = (role: string, hospitalId: number | null = null) => ({ id: 7, username: 'boss', name: '김관리', role, hospitalId });
const HEADERS = { 'Content-Type': 'application/json', 'X-Requested-With': 'admin-next' };
const GRANT = { member: 'kim01', direction: 'add', amount: 3000, reason: '이벤트 보상' };

describe('admin API: points page', () => {
  let app: INestApplication;
  const realFetch = global.fetch;
  const events: string[] = [];
  const rwCalls: { sql: string; values: unknown[] }[] = [];
  const roCalls: { sql: string; values: unknown[] }[] = [];
  let members: Record<number, string>;
  let ledger: { id: number; member_id: number; type: string; amount: number; balance: number; reason: string; expires_at: string | null }[];
  let lots: { id: number; member_id: number; remaining: number; expires_at: string | null }[];
  let allocs: unknown[][];
  let settings: Record<string, string>;
  let lockTaken = true;
  let auditFails = false;
  let commits = 0;
  let rollbacks = 0;
  let rwEmpty = false;

  const roStub = {
    query: jest.fn(async (sql: string, values: unknown[] = []) => {
      roCalls.push({ sql, values });
      if (sql.startsWith('SELECT skey, sval FROM gangnamunni_point_settings')) return [Object.entries(settings).map(([skey, sval]) => ({ skey, sval }))];
      if (sql.includes('FROM gangnamunni_point_admin_audit') && sql.startsWith('SELECT COUNT')) return [[{ cnt: 1 }]];
      if (sql.includes('FROM gangnamunni_point_admin_audit')) {
        return [[{ id: 4, admin_id: 7, admin_username: 'boss', admin_role: 'super_admin', member_no: 5, member_id: 'kim01', direction: 'sub', amount: 500, reason: '오지급 회수', balance_before: 3500, balance_after: 3000, point_id: 90, created_at: '2026-11-30 11:00:00' }]];
      }
      if (sql.includes('FROM g5_member') && sql.includes('mb_nick LIKE')) return [[{ mb_no: 5, mb_id: 'kim01', mb_nick: '민지', mb_email: 'a@b.kr' }]];
      throw new Error(`unexpected read-only sql: ${sql}`);
    }),
  };
  const conn = {
    query: jest.fn(async (sql: string, values: unknown[] = []) => {
      rwCalls.push({ sql, values });
      events.push(sql.split(' ').slice(0, 3).join(' '));
      if (sql.startsWith('SELECT mb_no, mb_id FROM g5_member WHERE mb_no = ?')) { const n = values[0] as number; return [members[n] ? [{ mb_no: n, mb_id: members[n] }] : []]; }
      if (sql.startsWith('SELECT mb_no, mb_id FROM g5_member WHERE mb_id = ?')) {
        const e = Object.entries(members).find(([, id]) => id === values[0]);
        return [e ? [{ mb_no: Number(e[0]), mb_id: e[1] }] : []];
      }
      if (sql.startsWith('SELECT GET_LOCK')) return [[{ acquired: lockTaken ? 1 : 0 }]];
      if (sql.startsWith('SELECT RELEASE_LOCK')) return [[{ r: 1 }]];
      if (sql.startsWith('SELECT sval FROM gangnamunni_point_settings')) { const v = settings[values[0] as string]; return [v === undefined ? [] : [{ sval: v }]]; }
      if (sql.startsWith('SELECT balance FROM gangnamunni_points')) {
        const rows = ledger.filter((r) => r.member_id === values[0]);
        return [rows.length ? [{ balance: rows[rows.length - 1].balance }] : []];
      }
      if (sql.startsWith('INSERT INTO gangnamunni_points ')) {
        const id = 100 + ledger.length;
        ledger.push({ id, member_id: values[0] as number, type: values[1] as string, amount: values[2] as number, balance: values[3] as number, reason: values[4] as string, expires_at: values[7] as string | null });
        return [{ insertId: id, affectedRows: 1 }];
      }
      if (sql.startsWith('INSERT INTO gangnamunni_point_lots')) { lots.push({ id: 500 + lots.length, member_id: values[0] as number, remaining: values[3] as number, expires_at: values[4] as string | null }); return [{ affectedRows: 1 }]; }
      if (sql.startsWith('SELECT id, remaining FROM gangnamunni_point_lots')) {
        return [lots.filter((l) => l.member_id === values[0] && l.remaining > 0).sort((a, b) => (a.expires_at ?? '9999').localeCompare(b.expires_at ?? '9999') || a.id - b.id)];
      }
      if (sql.startsWith('UPDATE gangnamunni_point_lots')) { const l = lots.find((x) => x.id === values[1])!; l.remaining -= values[0] as number; return [{ affectedRows: 1 }]; }
      if (sql.startsWith('INSERT INTO gangnamunni_point_lot_allocs')) { allocs.push(values); return [{ affectedRows: 1 }]; }
      if (sql.startsWith('INSERT INTO gangnamunni_point_admin_audit')) {
        if (auditFails) throw Object.assign(new Error('table missing'), { code: 'ER_NO_SUCH_TABLE', errno: 1146 });
        return [{ affectedRows: 1 }];
      }
      if (sql.startsWith('INSERT INTO gangnamunni_point_settings')) { settings[values[0] as string] = values[1] as string; return [{ affectedRows: 1 }]; }
      throw new Error(`unexpected write sql: ${sql}`);
    }),
    beginTransaction: jest.fn(async () => { events.push('BEGIN'); }),
    commit: jest.fn(async () => { commits += 1; events.push('COMMIT'); }),
    rollback: jest.fn(async () => { rollbacks += 1; events.push('ROLLBACK'); }),
    release: jest.fn(),
    destroy: jest.fn(),
  };
  const rwPool = { query: jest.fn(), getConnection: jest.fn(async () => conn) };

  beforeAll(() => {
    global.fetch = jest.fn(async (_url: any, init: any) => {
      const cookie = init?.headers?.cookie || '';
      const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
      if (cookie.includes('super')) return json({ loggedIn: true, admin: admin('super_admin') });
      if (cookie.includes('hospital12')) return json({ loggedIn: true, admin: admin('hospital_super_admin', 12) });
      return json({ loggedIn: false, admin: null });
    }) as any;
  });
  beforeEach(async () => {
    process.env.ADMIN_PANEL_ENABLED = '1';
    process.env.ADMIN_HOSPITALS_ENABLED = '1';
    process.env.ADMIN_POINTS_ENABLED = '1';
    process.env.ADMIN_POINTS_WRITE = '1';
    members = { 5: 'kim01', 6: 'lee02' };
    ledger = [{ id: 1, member_id: 5, type: 'earn', amount: 4000, balance: 4000, reason: '가입', expires_at: null }];
    lots = [{ id: 10, member_id: 5, remaining: 1000, expires_at: '2026-12-31' }, { id: 11, member_id: 5, remaining: 3000, expires_at: null }];
    allocs = [];
    settings = { schema_version: '3', enabled: '1' };
    lockTaken = true; auditFails = false; commits = 0; rollbacks = 0; rwEmpty = false;
    events.length = 0; rwCalls.length = 0; roCalls.length = 0;
    rwPool.getConnection.mockClear();
    conn.destroy.mockClear();
    conn.release.mockClear();
    @Global() @Module({ providers: [{ provide: DB, useValue: roStub }, { provide: DB_RW, useValue: { get: () => (rwEmpty ? null : rwPool) } }], exports: [DB, DB_RW] }) class TestDbModule {}
    const mod = await Test.createTestingModule({ imports: [TestDbModule, AdminAuthModule, MeModule, PointsModule] }).compile();
    app = mod.createNestApplication();
    await app.init();
  });
  afterEach(async () => { await app.close(); });
  afterAll(() => {
    global.fetch = realFetch;
    for (const k of ['ADMIN_PANEL_ENABLED', 'ADMIN_HOSPITALS_ENABLED', 'ADMIN_POINTS_ENABLED', 'ADMIN_POINTS_WRITE']) delete process.env[k];
  });

  const post = (p: string, body: unknown, cookie: string | null = SUPER, headers: Record<string, string> = HEADERS) => {
    let r = request(app.getHttpServer()).post(p).set(headers);
    if (cookie) r = r.set('Cookie', cookie);
    return r.send(body as any);
  };
  const get = (p: string, cookie: string | null = SUPER) => {
    let r = request(app.getHttpServer()).get(p);
    if (cookie) r = r.set('Cookie', cookie);
    return r;
  };

  it('answers 404 while the switches are off, 403 without the CSRF marker, 401 without a session and 403 for hospital accounts', async () => {
    process.env.ADMIN_POINTS_WRITE = '0';
    expect((await post('/v1/points/grant', GRANT)).status).toBe(404);
    process.env.ADMIN_POINTS_WRITE = '1';
    process.env.ADMIN_POINTS_ENABLED = '0';
    expect((await get('/v1/points/settings')).status).toBe(404);
    expect((await post('/v1/points/grant', GRANT)).status).toBe(404);
    process.env.ADMIN_POINTS_ENABLED = '1';
    const noMarker = await post('/v1/points/grant', GRANT, SUPER, { 'Content-Type': 'application/json' });
    expect([noMarker.status, noMarker.body]).toEqual([403, { error: 'csrf' }]);
    expect((await post('/v1/points/grant', GRANT, null)).status).toBe(401);
    expect((await get('/v1/points/settings', null)).status).toBe(401);
    for (const path of ['/v1/points/settings', '/v1/points/ledger', '/v1/points/top', '/v1/points/grants', '/v1/points/members?q=a']) expect((await get(path, HOSPITAL)).status).toBe(403);
    expect((await post('/v1/points/grant', GRANT, HOSPITAL)).status).toBe(403);
    expect((await post('/v1/points/settings', {}, HOSPITAL)).status).toBe(403);
    expect(rwPool.getConnection).not.toHaveBeenCalled();
    expect(rwCalls).toHaveLength(0);
  });

  it('adds points in one transaction under the member lock and journals who, whom, how much and why', async () => {
    const r = await post('/v1/points/grant', { ...GRANT, reason: '  이벤트 보상  ' });
    expect([r.status, r.body]).toEqual([200, { ok: true, balance: 7000, pointId: 101 }]);
    const lockAt = events.findIndex((e) => e.startsWith('SELECT GET_LOCK'));
    expect(events[0]).toBe('SELECT mb_no, mb_id');
    expect(lockAt).toBeGreaterThan(0);
    expect(events.indexOf('BEGIN')).toBeGreaterThan(lockAt);
    expect(events.indexOf('INSERT INTO gangnamunni_point_admin_audit')).toBeGreaterThan(events.indexOf('INSERT INTO gangnamunni_points'));
    expect(events.indexOf('COMMIT')).toBeGreaterThan(events.indexOf('INSERT INTO gangnamunni_point_admin_audit'));
    expect(events[events.length - 1].startsWith('SELECT RELEASE_LOCK')).toBe(true);
    expect(rwCalls.find((c) => c.sql.startsWith('SELECT GET_LOCK'))!.values).toEqual(['pts_5']);
    expect(ledger[1]).toMatchObject({ member_id: 5, type: 'admin_add', amount: 3000, balance: 7000, reason: '이벤트 보상', expires_at: null });
    const audit = rwCalls.find((c) => c.sql.startsWith('INSERT INTO gangnamunni_point_admin_audit'))!;
    expect(audit.values).toEqual([7, 'boss', 'super_admin', 5, 'kim01', 'add', 3000, '이벤트 보상', 101, 4000, 7000, expect.any(String)]);
    expect(commits).toBe(1);
    expect(rollbacks).toBe(0);
  });

  it('takes the member by number as well, and from the lots that expire first', async () => {
    settings.v2_schema_version = '1';
    const r = await post('/v1/points/grant', { member: '5', direction: 'sub', amount: 2500, reason: '오지급 회수' });
    expect([r.status, r.body]).toEqual([200, { ok: true, balance: 1500, pointId: 101 }]);
    expect(ledger[1]).toMatchObject({ type: 'admin_sub', amount: 2500, balance: 1500 });
    expect(lots.map((l) => l.remaining)).toEqual([0, 1500]);
    expect(allocs).toEqual([[101, 10, 1000], [101, 11, 1500]]);
    const audit = rwCalls.find((c) => c.sql.startsWith('INSERT INTO gangnamunni_point_admin_audit'))!;
    expect(audit.values.slice(5, 11)).toEqual(['sub', 2500, '오지급 회수', 101, 4000, 1500]);
  });

  it('opens a lot with the v2 expiry for a credit while the v2 rule is on', async () => {
    Object.assign(settings, { v2_schema_version: '1', v2_policy_enabled: '1', v2_expire_days: '90' });
    expect((await post('/v1/points/grant', GRANT)).status).toBe(200);
    expect(ledger[1].expires_at).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(lots[2]).toMatchObject({ member_id: 5, remaining: 3000, expires_at: ledger[1].expires_at });
  });

  it('refuses a deduction above the balance (409 with the balance) and writes nothing', async () => {
    const r = await post('/v1/points/grant', { ...GRANT, direction: 'sub', amount: 4001 });
    expect([r.status, r.body]).toEqual([409, { error: 'insufficient', balance: 4000 }]);
    expect(ledger).toHaveLength(1);
    expect(rwCalls.some((c) => c.sql.startsWith('INSERT'))).toBe(false);
    expect(commits).toBe(0);
    expect(rollbacks).toBe(1);
    expect(events[events.length - 1].startsWith('SELECT RELEASE_LOCK')).toBe(true);
  });

  it('refuses a grant without a reason (400) before the database is touched', async () => {
    for (const body of [{ member: 'kim01', direction: 'add', amount: 10 }, { ...GRANT, reason: '' }, { ...GRANT, reason: '   ' }, { ...GRANT, reason: 'a' }, { ...GRANT, reason: 'x'.repeat(201) }, { ...GRANT, extra: 1 }, []]) {
      const r = await post('/v1/points/grant', body);
      expect([r.status, r.body.error]).toEqual([400, 'invalid']);
    }
    expect(rwPool.getConnection).not.toHaveBeenCalled();
    expect(ledger).toHaveLength(1);
  });

  it('answers 422 for an unknown member and 503 when the lock is busy, without a ledger or journal row', async () => {
    const nobody = await post('/v1/points/grant', { ...GRANT, member: 'nobody' });
    expect([nobody.status, nobody.body]).toEqual([422, { error: 'member_not_found' }]);
    lockTaken = false;
    const busy = await post('/v1/points/grant', GRANT);
    expect([busy.status, busy.body]).toEqual([503, { error: 'busy' }]);
    expect(events).not.toContain('BEGIN');
    expect(ledger).toHaveLength(1);
    expect(rwCalls.some((c) => c.sql.startsWith('INSERT'))).toBe(false);
  });

  it('does not change the points when the journal row cannot be written (503, rollback, no commit)', async () => {
    auditFails = true;
    const r = await post('/v1/points/grant', GRANT);
    expect([r.status, r.body]).toEqual([503, { error: 'write_unavailable' }]);
    expect(commits).toBe(0);
    expect(rollbacks).toBe(1);
    expect(events[events.length - 1].startsWith('SELECT RELEASE_LOCK')).toBe(true);
  });

  it('drops the connection when the member lock cannot be released, and refuses a balance above the column size', async () => {
    const orig = conn.query.getMockImplementation()!;
    conn.query.mockImplementation(async (sql: string, values: unknown[] = []) => {
      if (sql.startsWith('SELECT RELEASE_LOCK')) throw new Error('gone');
      return orig(sql, values);
    });
    try {
      expect((await post('/v1/points/grant', GRANT)).status).toBe(200);
      expect(conn.destroy).toHaveBeenCalledTimes(1);
      expect(conn.release).not.toHaveBeenCalled();
    } finally { conn.query.mockImplementation(orig); }
    ledger.push({ id: 900, member_id: 6, type: 'admin_add', amount: 1, balance: 2_147_483_000, reason: 'x', expires_at: null });
    const big = await post('/v1/points/grant', { member: 'lee02', direction: 'add', amount: 1000, reason: '한도 확인' });
    expect([big.status, big.body]).toEqual([409, { error: 'balance_too_large' }]);
  });

  it('answers 503 when the write user is not configured', async () => {
    rwEmpty = true;
    const r = await post('/v1/points/grant', GRANT);
    expect([r.status, r.body]).toEqual([503, { error: 'write_unavailable' }]);
  });

  it('saves the basic settings with parameters and answers with the saved values', async () => {
    const body = { enabled: true, signup_enabled: true, review_enabled: false, booking_enabled: true, signup_point: 1500, review_default_point: 500, booking_percent: 2, expire_days: 365 };
    const r = await post('/v1/points/settings', body);
    expect(r.status).toBe(200);
    expect(r.body.basic).toMatchObject({ enabled: true, review_enabled: false, signup_point: 1500, booking_percent: 2, expire_days: 365 });
    expect(settings).toMatchObject({ signup_point: '1500', review_enabled: '0', booking_percent: '2' });
    expect(rwCalls.filter((c) => c.sql.startsWith('INSERT INTO gangnamunni_point_settings')).every((c) => c.sql.includes('(?, ?)'))).toBe(true);
    expect(commits).toBe(1);
    expect((await post('/v1/points/settings', { ...body, signup_point: -5 })).status).toBe(400);
    expect((await post('/v1/points/settings', { ...body, schema_version: 9 })).status).toBe(400);
    expect(settings.schema_version).toBe('3');
  });

  it('saves v2 only when its schema exists and switches the expire job and point use off before the lots are rebuilt', async () => {
    const sw = { v2_policy_enabled: true, v2_expire_job_enabled: true, v2_point_use_enabled: true, v2_progress_enabled: false, v2_first_review_enabled: false };
    expect((await post('/v1/points/settings/v2', sw)).body).toEqual({ error: 'v2_not_ready' });
    settings.v2_schema_version = '1';
    const r = await post('/v1/points/settings/v2', sw);
    expect(r.status).toBe(200);
    expect(settings).toMatchObject({ v2_policy_enabled: '1', v2_expire_job_enabled: '0', v2_point_use_enabled: '0' });
    settings.lots_ready = '1';
    await post('/v1/points/settings/v2', sw);
    expect(settings).toMatchObject({ v2_expire_job_enabled: '1', v2_point_use_enabled: '1' });
  });

  it('shows the journal of manual changes, filtered by member with parameters only', async () => {
    const r = await get('/v1/points/grants?member=kim01&page=2');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ total: 1, page: 2, perPage: 20 });
    expect(r.body.items[0]).toEqual({
      id: 4, adminId: 7, adminUsername: 'boss', adminRole: 'super_admin', memberNo: 5, memberId: 'kim01', nick: '', email: '', direction: 'sub', amount: 500, reason: '오지급 회수',
      balanceBefore: 3500, balanceAfter: 3000, pointId: 90, createdAt: '2026-11-30 11:00:00',
    });
    const q = roCalls.find((c) => c.sql.includes('ORDER BY a.created_at DESC'))!;
    expect(q.values).toEqual(['kim01', '%kim01%', '%kim01%', 20, 20]);
    expect(q.sql).not.toContain('kim01');
  });

  it('finds members for the grant dialog by nickname, e-mail, login id or number, with parameters only', async () => {
    const r = await get('/v1/points/members?q=%EB%AF%BC');
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [{ memberNo: 5, memberId: 'kim01', nick: '민지', email: 'a@b.kr' }] });
    const q = roCalls.find((c) => c.sql.includes('mb_nick LIKE'))!;
    expect(q.sql).not.toContain('민');
    expect(q.values).toContain('%민%');
    expect((await get('/v1/points/members?q=')).body).toEqual({ items: [] });
  });

  it('answers 503 while the point schema is older than the PHP ledger needs', async () => {
    settings.schema_version = '2';
    expect((await get('/v1/points/settings')).body).toEqual({ error: 'points_schema_outdated' });
  });
});
