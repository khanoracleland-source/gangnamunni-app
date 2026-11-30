import { Test } from '@nestjs/testing';
import { Global, INestApplication, Module } from '@nestjs/common';
import request from 'supertest';
import { AdminAuthModule } from '../admin-auth/admin-auth.module';
import { MenuFavoritesModule } from './menu-favorites.module';
import { DB, DB_RW } from '../db/db.module';

const SUPER = 'PHPSESSID=super';
const HEADERS = { 'Content-Type': 'application/json', 'X-Requested-With': 'admin-next' };
const admin = { id: 7, username: 'a7', name: '관리', role: 'super_admin', hospitalId: null };

describe('admin API: menu favorites (toggle)', () => {
  let app: INestApplication;
  let rwOn = true;
  let firstTime = false;
  let removedRows = 0;
  let count = 3;
  let nextSort = 40;
  let addError: string | null = null;
  let failWith: string | null = null;
  const realFetch = global.fetch;
  const log: string[] = [];
  const sqls: { sql: string; values: unknown[] }[] = [];
  const conn = {
    query: jest.fn(async (sql: string, values: unknown[] = []) => {
      sqls.push({ sql, values });
      if (failWith) { const e: any = new Error('x'); e.code = failWith; throw e; }
      if (sql.startsWith('INSERT IGNORE INTO gangnamunni_admin_menu_favorite_state')) return [{ affectedRows: firstTime ? 1 : 0 }];
      if (sql.startsWith('INSERT IGNORE INTO gangnamunni_admin_menu_favorites')) return [{ affectedRows: 1 }];
      if (sql.startsWith('DELETE FROM gangnamunni_admin_menu_favorites')) return [{ affectedRows: removedRows }];
      if (sql.startsWith('SELECT COUNT(*)')) return [[{ n: count, next_sort: nextSort }]];
      if (sql.startsWith('INSERT INTO gangnamunni_admin_menu_favorites')) {
        if (addError) { const e: any = new Error('dup'); e.code = addError; throw e; }
        return [{ affectedRows: 1 }];
      }
      throw new Error(`unexpected sql: ${sql}`);
    }),
    beginTransaction: jest.fn(async () => { log.push('begin'); }),
    commit: jest.fn(async () => { log.push('commit'); }),
    rollback: jest.fn(async () => { log.push('rollback'); }),
    release: jest.fn(() => { log.push('release'); }),
  };
  const ro = { query: jest.fn(async () => { throw new Error('the toggle must not read through the read-only pool'); }) };
  const rw = { query: jest.fn(), getConnection: jest.fn(async () => conn) };

  beforeAll(() => {
    global.fetch = jest.fn(async (_u: any, init: any) => {
      const cookie = init?.headers?.cookie || '';
      const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
      return cookie.includes('super') ? json({ loggedIn: true, admin }) : json({ loggedIn: false, admin: null });
    }) as any;
  });
  beforeEach(async () => {
    process.env.ADMIN_PANEL_ENABLED = '1';
    process.env.ADMIN_MENU_FAVORITES_ENABLED = '1';
    rwOn = true; firstTime = false; removedRows = 0; count = 3; nextSort = 40; addError = null; failWith = null; log.length = 0; sqls.length = 0;
    @Global() @Module({ providers: [{ provide: DB, useValue: ro }, { provide: DB_RW, useValue: { get: () => (rwOn ? rw : null) } }], exports: [DB, DB_RW] }) class TestDbModule {}
    const mod = await Test.createTestingModule({ imports: [TestDbModule, AdminAuthModule, MenuFavoritesModule] }).compile();
    app = mod.createNestApplication();
    await app.init();
  });
  afterEach(async () => { await app.close(); });
  afterAll(() => { global.fetch = realFetch; delete process.env.ADMIN_PANEL_ENABLED; delete process.env.ADMIN_MENU_FAVORITES_ENABLED; });

  const post = (body: unknown, cookie?: string, headers: Record<string, string> = HEADERS) => {
    let r = request(app.getHttpServer()).post('/v1/menu/favorites/toggle').set(headers).send(body as object);
    if (cookie) r = r.set('Cookie', cookie);
    return r;
  };

  it('is off by default: 404 and nothing opened', async () => {
    process.env.ADMIN_MENU_FAVORITES_ENABLED = '0';
    expect((await post({ menuKey: 'points' }, SUPER)).status).toBe(404);
    expect(rw.getConnection).not.toHaveBeenCalled();
  });

  it('checks CSRF before the session, then the session', async () => {
    expect((await post({ menuKey: 'points' }, SUPER, { 'Content-Type': 'application/json' })).status).toBe(403);
    expect((await post('{}', SUPER, { 'Content-Type': 'text/plain' })).status).toBe(403);
    expect((await post({ menuKey: 'points' })).status).toBe(401);
    expect(rw.getConnection).not.toHaveBeenCalled();
  });

  it('refuses a key that is not a plain menu key, with no SQL', async () => {
    for (const bad of [{}, { menuKey: '' }, { menuKey: 'Points' }, { menuKey: 'a-b' }, { menuKey: '../x' }, { menuKey: 'a'.repeat(81) }, { menuKey: ['points'] }, { menuKey: 5 }, { menuKey: null }]) {
      const r = await post(bad, SUPER);
      expect(r.status).toBe(400);
      expect(r.body.error).toBe('bad_menu_key');
    }
    expect(rw.getConnection).not.toHaveBeenCalled();
  });

  it('answers 503 write_unavailable without a write user', async () => {
    rwOn = false;
    const r = await post({ menuKey: 'points' }, SUPER);
    expect(r.status).toBe(503);
    expect(r.body.error).toBe('write_unavailable');
  });

  it('stars a page for an admin who has been through the stars: no defaults, next sort value, one transaction', async () => {
    const r = await post({ menuKey: 'points' }, SUPER);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ favorite: true, menuKey: 'points' });
    expect(sqls.filter((q) => q.sql.startsWith('INSERT IGNORE INTO gangnamunni_admin_menu_favorites'))).toHaveLength(0);
    expect(sqls.find((q) => q.sql.startsWith('INSERT INTO gangnamunni_admin_menu_favorites'))?.values).toEqual([7, 'points', 40]);
    expect(log).toEqual(['begin', 'commit', 'release']);
  });

  it('removes the star when it is there', async () => {
    removedRows = 1;
    const r = await post({ menuKey: 'points' }, SUPER);
    expect(r.body).toEqual({ favorite: false, menuKey: 'points' });
    expect(sqls.some((q) => q.sql.startsWith('INSERT INTO gangnamunni_admin_menu_favorites'))).toBe(false);
    expect(log).toEqual(['begin', 'commit', 'release']);
  });

  it('first time ever: stores the three defaults (sort 10, 20, 30) before toggling, so a starred default is un-starred', async () => {
    firstTime = true; removedRows = 1;
    const r = await post({ menuKey: 'hospitals' }, SUPER);
    expect(r.body).toEqual({ favorite: false, menuKey: 'hospitals' });
    expect(sqls.filter((q) => q.sql.startsWith('INSERT IGNORE INTO gangnamunni_admin_menu_favorites')).map((q) => q.values)).toEqual([[7, 'hospitals', 10], [7, 'bookings', 20], [7, 'booking_revenue', 30]]);
  });

  it('every query is bound to the session admin id', async () => {
    firstTime = true;
    await post({ menuKey: 'points', adminId: 99, admin_id: 99 }, SUPER);
    expect(sqls.length).toBeGreaterThan(3);
    expect(sqls.every((q) => q.values[0] === 7)).toBe(true);
  });

  it('refuses the 101st star with 409 too_many and rolls back', async () => {
    count = 100;
    const r = await post({ menuKey: 'points' }, SUPER);
    expect(r.status).toBe(409);
    expect(r.body.error).toBe('too_many');
    expect(log).toEqual(['begin', 'rollback', 'release']);
  });

  it('treats a duplicate key (a second tab at the same moment) as starred', async () => {
    addError = 'ER_DUP_ENTRY';
    const r = await post({ menuKey: 'points' }, SUPER);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ favorite: true, menuKey: 'points' });
    expect(log).toEqual(['begin', 'commit', 'release']);
  });

  it('answers 503 not_ready while the GRANTs are missing, and gives the connection back', async () => {
    failWith = 'ER_TABLEACCESS_DENIED_ERROR';
    const r = await post({ menuKey: 'points' }, SUPER);
    expect(r.status).toBe(503);
    expect(r.body.error).toBe('not_ready');
    expect(log).toContain('rollback');
    expect(log[log.length - 1]).toBe('release');
  });
});
