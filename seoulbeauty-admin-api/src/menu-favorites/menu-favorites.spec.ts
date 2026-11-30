import { Test } from '@nestjs/testing';
import { Global, INestApplication, Module } from '@nestjs/common';
import request from 'supertest';
import { AdminAuthModule } from '../admin-auth/admin-auth.module';
import { MeModule } from '../me/me.module';
import { MenuFavoritesModule } from './menu-favorites.module';
import { DB, DB_RW } from '../db/db.module';

const SUPER = 'PHPSESSID=super';
const admin = (id: number) => ({ id, username: `a${id}`, name: '관리', role: 'super_admin', hospitalId: null });

describe('admin API: menu favorites (read)', () => {
  let app: INestApplication;
  let state: unknown[] = [];
  let stored: { menu_key: string }[] = [];
  let failWith: string | null = null;
  const realFetch = global.fetch;
  const reads: { sql: string; values: unknown[] }[] = [];
  const ro = {
    query: jest.fn(async (sql: string, values: unknown[] = []) => {
      reads.push({ sql, values });
      if (failWith) { const e: any = new Error('x'); e.code = failWith; throw e; }
      if (sql.startsWith('SELECT menu_key')) return [stored];
      if (sql.startsWith('SELECT initialized')) return [state];
      throw new Error(`unexpected sql: ${sql}`);
    }),
  };

  beforeAll(() => {
    global.fetch = jest.fn(async (_u: any, init: any) => {
      const cookie = init?.headers?.cookie || '';
      const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
      if (cookie.includes('super')) return json({ loggedIn: true, admin: admin(7) });
      return json({ loggedIn: false, admin: null });
    }) as any;
  });
  beforeEach(async () => {
    process.env.ADMIN_PANEL_ENABLED = '1';
    process.env.ADMIN_MENU_FAVORITES_ENABLED = '1';
    state = []; stored = []; failWith = null; reads.length = 0;
    @Global() @Module({ providers: [{ provide: DB, useValue: ro }, { provide: DB_RW, useValue: { get: () => null } }], exports: [DB, DB_RW] }) class TestDbModule {}
    const mod = await Test.createTestingModule({ imports: [TestDbModule, AdminAuthModule, MeModule, MenuFavoritesModule] }).compile();
    app = mod.createNestApplication();
    await app.init();
  });
  afterEach(async () => { await app.close(); });
  afterAll(() => { global.fetch = realFetch; delete process.env.ADMIN_PANEL_ENABLED; delete process.env.ADMIN_MENU_FAVORITES_ENABLED; });

  const get = (p: string, cookie?: string) => { let r = request(app.getHttpServer()).get(p); if (cookie) r = r.set('Cookie', cookie); return r; };

  it('is off by default: 404 and no SQL, and /v1/me says so', async () => {
    process.env.ADMIN_MENU_FAVORITES_ENABLED = '0';
    expect((await get('/v1/menu/favorites', SUPER)).status).toBe(404);
    expect(reads.length).toBe(0);
    expect((await get('/v1/me', SUPER)).body.features.menuFavorites).toBe(false);
  });

  it('/v1/me reports the switch when it is on', async () => {
    expect((await get('/v1/me', SUPER)).body.features.menuFavorites).toBe(true);
  });

  it('answers 401 without a session', async () => {
    expect((await get('/v1/menu/favorites')).status).toBe(401);
    expect(reads.length).toBe(0);
  });

  it('gives the defaults to an admin who never starred anything, without writing', async () => {
    const r = await get('/v1/menu/favorites', SUPER);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ keys: ['hospitals', 'bookings', 'booking_revenue'] });
    expect(reads.every((q) => q.sql.startsWith('SELECT') && q.values[0] === 7 && q.values.length === 1)).toBe(true);
  });

  it('gives the stored keys in order once the admin has been through the stars (an empty list stays empty)', async () => {
    state = [{ initialized: 1 }];
    stored = [{ menu_key: 'points' }, { menu_key: 'hospitals' }];
    expect((await get('/v1/menu/favorites', SUPER)).body).toEqual({ keys: ['points', 'hospitals'] });
    stored = [];
    expect((await get('/v1/menu/favorites', SUPER)).body).toEqual({ keys: [] });
  });

  it('answers 503 not_ready while the tables or GRANTs are missing', async () => {
    failWith = 'ER_TABLEACCESS_DENIED_ERROR';
    const r = await get('/v1/menu/favorites', SUPER);
    expect(r.status).toBe(503);
    expect(r.body.error).toBe('not_ready');
  });
});
