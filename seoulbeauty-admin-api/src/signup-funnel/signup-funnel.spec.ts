import { Test } from '@nestjs/testing';
import { Global, INestApplication, Module } from '@nestjs/common';
import request from 'supertest';
import { AdminAuthModule } from '../admin-auth/admin-auth.module';
import { SignupFunnelModule } from './signup-funnel.module';
import { buildFunnel, platformOf, rangeOf } from './signup-funnel.logic';
import { DB, DB_RW } from '../db/db.module';

describe('signup funnel logic', () => {
  const rows = [
    { step: 1, platform: 'web', visitors: 80 }, { step: 1, platform: 'app', visitors: 20 },
    { step: 2, platform: 'web', visitors: 40 }, { step: 2, platform: 'app', visitors: 10 },
    { step: 3, platform: 'web', visitors: 30 }, { step: 3, platform: 'app', visitors: 5 },
    { step: 4, platform: 'web', visitors: 25 }, { step: 4, platform: 'app', visitors: 5 },
    { step: 5, platform: 'web', visitors: 20 }, { step: 5, platform: 'app', visitors: 4 },
  ];
  it('all platforms: counts, share of start, drop from previous step', () => {
    const f = buildFunnel(rows, 'all');
    expect(f.steps.map((s) => s.visitors)).toEqual([100, 50, 35, 30, 24]);
    expect(f.steps.map((s) => s.ofStart)).toEqual([100, 50, 35, 30, 24]);
    expect(f.steps.map((s) => s.dropFromPrev)).toEqual([0, 50, 30, 14.3, 20]);
    expect(f.overall).toBe(24);
    expect(f.platforms).toEqual({ web: 80, app: 20 });
    expect(f.completion).toEqual({ web: 25, app: 20 });
  });
  it('one platform only', () => {
    expect(buildFunnel(rows, 'app').steps.map((s) => s.visitors)).toEqual([20, 10, 5, 5, 4]);
  });
  it('empty: zeros, no division by zero', () => {
    const f = buildFunnel([], 'all');
    expect(f.steps.every((s) => s.visitors === 0 && s.ofStart === 0 && s.dropFromPrev === 0)).toBe(true);
  });
  it('a step never shows more visitors than the step before (a visitor who skipped one)', () => {
    expect(buildFunnel([{ step: 1, platform: 'web', visitors: 10 }, { step: 2, platform: 'web', visitors: 12 }], 'all').steps[1].visitors).toBe(10);
  });
  it('query values fall back to safe defaults', () => {
    expect(rangeOf('30d')).toBe('30d'); expect(rangeOf('constructor')).toBe('7d'); expect(rangeOf(undefined)).toBe('7d');
    expect(platformOf('app')).toBe('app'); expect(platformOf("x' OR 1=1")).toBe('all');
  });
});

describe('GET /v1/signup-funnel', () => {
  let app: INestApplication;
  const realFetch = global.fetch;
  const sqls: { sql: string; values: unknown[] }[] = [];
  let mode: 'ok' | 'missing' | 'other' = 'ok';
  const dbStub = { query: jest.fn(async (sql: string, values: unknown[] = []) => {
    sqls.push({ sql, values });
    if (mode === 'missing') throw Object.assign(new Error("Table doesn't exist"), { code: 'ER_NO_SUCH_TABLE', errno: 1146 });
    if (mode === 'other') throw new Error('boom');
    return [[{ step: 1, platform: 'web', visitors: '10' }, { step: 2, platform: 'web', visitors: '5' }]];
  }) };
  const rwStub = { get: () => null };

  beforeAll(async () => {
    process.env.ADMIN_PANEL_ENABLED = '1';
    global.fetch = jest.fn(async (_u: any, init: any) => {
      const c = init?.headers?.cookie || '';
      const j = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
      if (c.includes('super')) return j({ loggedIn: true, admin: { id: 1, username: 'b', name: 'b', role: 'super_admin', hospitalId: null } });
      if (c.includes('plain')) return j({ loggedIn: true, admin: { id: 2, username: 'p', name: 'p', role: 'admin', hospitalId: null } });
      return j({ loggedIn: false, admin: null });
    }) as any;
    @Global() @Module({ providers: [{ provide: DB, useValue: dbStub }, { provide: DB_RW, useValue: rwStub }], exports: [DB, DB_RW] }) class TestDb {}
    const mod = await Test.createTestingModule({ imports: [TestDb, AdminAuthModule, SignupFunnelModule] }).compile();
    app = mod.createNestApplication();
    await app.init();
  });
  afterAll(async () => { await app.close(); global.fetch = realFetch; delete process.env.ADMIN_PANEL_ENABLED; });
  beforeEach(() => { sqls.length = 0; mode = 'ok'; dbStub.query.mockClear(); });
  const get = (q: string, cookie?: string) => { const r = request(app.getHttpServer()).get(`/v1/signup-funnel${q}`); return cookie ? r.set('Cookie', cookie) : r; };

  it('401 without a session, 403 for a non-super admin, DB untouched', async () => {
    await get('').expect(401);
    await get('', 'PHPSESSID=plain').expect(403);
    expect(dbStub.query).not.toHaveBeenCalled();
  });
  it('super admin: one parametrised query, numbers computed', async () => {
    const r = await get('?range=30d&platform=web', 'PHPSESSID=super').expect(200);
    expect(sqls).toHaveLength(1);
    expect(sqls[0].values).toEqual([29]);
    expect(sqls[0].sql).not.toMatch(/web|30d/);
    expect(r.body).toMatchObject({ range: '30d', platform: 'web', available: true });
    expect(r.body.steps.map((s: any) => s.visitors)).toEqual([10, 5, 0, 0, 0]);
    expect(r.body.steps[1]).toMatchObject({ ofStart: 50, dropFromPrev: 50 });
  });
  it('hostile query values are ignored', async () => {
    const r = await get("?range=1;DROP&platform=' OR 1=1", 'PHPSESSID=super').expect(200);
    expect(r.body).toMatchObject({ range: '7d', platform: 'all' });
    expect(sqls[0].values).toEqual([6]);
  });
  it('table not installed -> 200 available:false with zeros', async () => {
    mode = 'missing';
    const r = await get('', 'PHPSESSID=super').expect(200);
    expect(r.body.available).toBe(false);
    expect(r.body.steps.every((s: any) => s.visitors === 0)).toBe(true);
  });
  it('any other DB error is a 500, not an empty answer', async () => {
    mode = 'other';
    await get('', 'PHPSESSID=super').expect(500);
  });
});
