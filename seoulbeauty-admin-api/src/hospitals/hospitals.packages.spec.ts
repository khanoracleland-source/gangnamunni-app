import { Test } from '@nestjs/testing';
import { Global, INestApplication, Logger, Module } from '@nestjs/common';
import request from 'supertest';
import { AdminAuthModule } from '../admin-auth/admin-auth.module';
import { HospitalsModule } from './hospitals.module';
import { DB, DB_RW } from '../db/db.module';
import { optionKey } from './hospitals.packages.logic';

const SUPER = 'PHPSESSID=super';
const HOSPITAL = 'PHPSESSID=hospital12';
const MANAGER = 'PHPSESSID=manager12';
const admin = (role: string, hospitalId: number | null = null) => ({ id: 7, username: 'boss', name: '김관리', role, hospitalId });
const dbError = (code: string, errno: number) => Object.assign(new Error(code), { code, errno });

type Call = { sql: string; values: unknown[] };
type Pkg = { id: number; hospital_id: number; name: string; description: string | null; package_price: number; original_price: number; is_active: number; deleted_at: string | null; created_at: string; updated_at: string };
type Item = { package_id: number; treatment_id: number; sort_order: number; price_option_key: string | null };
type Ht = { id: number; hospital_id: number; treatment_id: number; price_min: number; price_max: number; status: string; is_active: number };
type Price = { id: number; hospital_treatment_id: number; option_name: string; body_part: string; dosage_value: number; dosage_unit: string; regular_price: number; price: number; is_representative: number; sort_order: number };

const key100 = optionKey({ optionName: '100U', bodyPart: '', dosageValue: '100', dosageUnit: 'U' });
const key50 = optionKey({ optionName: '50U', bodyPart: '', dosageValue: '50', dosageUnit: 'U' });

describe('admin API: hospital packages (read)', () => {
  let app: INestApplication;
  const realFetch = global.fetch;
  const roCalls: Call[] = [];
  const rwCalls: Call[] = [];
  let hospitals: Record<number, boolean>;
  let master: { id: number; name: string; category_id: number | null; is_active: number }[];
  let hts: Ht[];
  let prices: Price[];
  let packages: Pkg[];
  let items: Item[];
  let keyColumn: boolean;
  let packageTables: boolean;
  let pricesTable: boolean;

  const handler = async (sql: string, values: unknown[] = []): Promise<unknown> => {
    if (sql.startsWith('SELECT id FROM gangnamunni_hospitals WHERE id = ?')) return [hospitals[values[0] as number] ? [{ id: values[0] }] : []];
    if (sql.includes('FROM gangnamunni_treatment_packages') || sql.includes('FROM gangnamunni_treatment_package_items')) {
      if (!packageTables) throw dbError('ER_NO_SUCH_TABLE', 1146);
    }
    if (sql.startsWith('SELECT id, hospital_id, name, description')) {
      const live = packages.filter((p) => p.hospital_id === values[0] && p.deleted_at === null);
      return [live.sort((a, b) => b.is_active - a.is_active || b.created_at.localeCompare(a.created_at) || b.id - a.id)];
    }
    if (sql.startsWith('SELECT pi.package_id, pi.treatment_id')) {
      if (sql.includes('pi.price_option_key') && !keyColumn) throw dbError('ER_BAD_FIELD_ERROR', 1054);
      const [hid, ...ids] = values as number[];
      const rows = items.filter((i) => ids.includes(i.package_id)).sort((a, b) => a.package_id - b.package_id || a.sort_order - b.sort_order).map((i) => ({
        package_id: i.package_id, treatment_id: i.treatment_id, sort_order: i.sort_order, ...(sql.includes('pi.price_option_key') ? { price_option_key: i.price_option_key } : {}),
        treatment_name: master.find((m) => m.id === i.treatment_id)?.name ?? null, category_name: '주사',
        assigned: hts.some((h) => h.hospital_id === hid && h.treatment_id === i.treatment_id && h.status === 'active' && h.is_active === 1) ? 1 : 0,
      }));
      return [rows];
    }
    if (sql.startsWith('SELECT COUNT(*) AS total')) {
      const live = packages.filter((p) => p.hospital_id === values[0] && p.deleted_at === null);
      const pct = live.map((p) => (p.original_price > 0 ? Math.round(((p.original_price - p.package_price) / p.original_price) * 1000) / 10 : 0));
      return [[{ total: live.length, active_count: live.reduce((s, p) => s + p.is_active, 0), avg_discount: live.length ? pct.reduce((s, x) => s + x, 0) / live.length : null }]];
    }
    if (sql.startsWith('SELECT DISTINCT tm.id, tm.name')) {
      const ids = new Set(hts.filter((h) => h.hospital_id === values[0] && h.status === 'active' && h.is_active === 1).map((h) => h.treatment_id));
      return [master.filter((m) => ids.has(m.id) && m.is_active === 1).map((m) => ({ id: m.id, name: m.name, category_id: m.category_id, category_name: '주사', category_order: 1 }))];
    }
    if (sql.startsWith('SELECT ht.id AS ht_id')) {
      if (!pricesTable) throw dbError('ER_NO_SUCH_TABLE', 1146);
      const [hid, ...only] = values as number[];
      const rows: unknown[] = [];
      for (const h of hts.filter((x) => x.hospital_id === hid && x.status === 'active' && x.is_active === 1 && (!sql.includes('IN (') || only.includes(x.treatment_id)))) {
        const mine = prices.filter((p) => p.hospital_treatment_id === h.id).sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
        const base = { ht_id: h.id, treatment_id: h.treatment_id, price_min: h.price_min, price_max: h.price_max };
        if (mine.length === 0) rows.push({ ...base, hp_id: null, option_name: null, body_part: null, dosage_value: null, dosage_unit: null, regular_price: null, price: null, is_representative: null });
        for (const p of mine) rows.push({ ...base, hp_id: p.id, option_name: p.option_name, body_part: p.body_part, dosage_value: p.dosage_value, dosage_unit: p.dosage_unit, regular_price: p.regular_price, price: p.price, is_representative: p.is_representative });
      }
      return [rows];
    }
    throw new Error(`unexpected SQL: ${sql.slice(0, 80)}`);
  };

  const roStub = { query: async (sql: string, values: unknown[] = []) => { roCalls.push({ sql, values }); return handler(sql, values); } };
  const rwStub = { get: () => ({ query: async (sql: string, values: unknown[] = []) => { rwCalls.push({ sql, values }); return handler(sql, values); }, getConnection: async () => { throw new Error('the read route must not open a write connection'); } }) };

  async function boot(): Promise<void> {
    @Global() @Module({ providers: [{ provide: DB, useValue: roStub }, { provide: DB_RW, useValue: rwStub }], exports: [DB, DB_RW] }) class TestDbModule {}
    const mod = await Test.createTestingModule({ imports: [TestDbModule, AdminAuthModule, HospitalsModule] }).compile();
    app = mod.createNestApplication();
    await app.init();
  }

  beforeAll(() => {
    global.fetch = jest.fn(async (_url: any, init: any) => {
      const cookie = init?.headers?.cookie || '';
      const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
      if (cookie.includes('super')) return json({ loggedIn: true, admin: admin('super_admin') });
      if (cookie.includes('hospital12')) return json({ loggedIn: true, admin: admin('hospital_super_admin', 12) });
      if (cookie.includes('manager12')) return json({ loggedIn: true, admin: admin('manager') });
      return json({ loggedIn: false, admin: null });
    }) as any;
  });
  beforeEach(async () => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    process.env.ADMIN_PANEL_ENABLED = '1';
    process.env.ADMIN_HOSPITALS_ENABLED = '1';
    process.env.ADMIN_HOSPITALS_WRITE = '1';
    process.env.ADMIN_HOSPITALS_TREATMENTS = '1';
    process.env.ADMIN_HOSPITALS_PACKAGES = '1';
    delete process.env.ADMIN_HOSPITALS_PACKAGES_WRITE;
    roCalls.length = 0; rwCalls.length = 0;
    hospitals = { 12: true, 13: true };
    master = [
      { id: 10, name: '주름 보톡스', category_id: 1, is_active: 1 },
      { id: 20, name: '사각턱 보톡스', category_id: 1, is_active: 1 },
      { id: 30, name: '코어톡스 사각턱', category_id: 1, is_active: 1 },
      { id: 40, name: '가격없음', category_id: 1, is_active: 1 },
    ];
    hts = [
      { id: 1, hospital_id: 12, treatment_id: 10, price_min: 0, price_max: 0, status: 'active', is_active: 1 },
      { id: 2, hospital_id: 12, treatment_id: 20, price_min: 0, price_max: 0, status: 'active', is_active: 1 },
      { id: 3, hospital_id: 12, treatment_id: 30, price_min: 0, price_max: 0, status: 'active', is_active: 1 },
      { id: 4, hospital_id: 12, treatment_id: 40, price_min: 0, price_max: 0, status: 'active', is_active: 1 },
      { id: 5, hospital_id: 13, treatment_id: 10, price_min: 0, price_max: 0, status: 'active', is_active: 1 },
    ];
    prices = [
      { id: 1, hospital_treatment_id: 1, option_name: '', body_part: '', dosage_value: 1, dosage_unit: '', regular_price: 10000, price: 10000, is_representative: 1, sort_order: 1 },
      { id: 2, hospital_treatment_id: 2, option_name: '50U', body_part: '', dosage_value: 50, dosage_unit: 'U', regular_price: 30000, price: 30000, is_representative: 1, sort_order: 1 },
      { id: 3, hospital_treatment_id: 2, option_name: '100U', body_part: '', dosage_value: 100, dosage_unit: 'U', regular_price: 50000, price: 45000, is_representative: 0, sort_order: 2 },
      { id: 4, hospital_treatment_id: 3, option_name: '', body_part: '', dosage_value: 1, dosage_unit: '', regular_price: 12000, price: 10000, is_representative: 1, sort_order: 1 },
      { id: 5, hospital_treatment_id: 5, option_name: '', body_part: '', dosage_value: 1, dosage_unit: '', regular_price: 99000, price: 99000, is_representative: 1, sort_order: 1 },
    ];
    packages = [
      { id: 1, hospital_id: 12, name: '윤곽 풀패키지', description: '설명', package_price: 45000, original_price: 52000, is_active: 1, deleted_at: null, created_at: '2026-03-25 10:00:00', updated_at: '2026-03-25 10:00:00' },
      { id: 2, hospital_id: 12, name: '꺼진 패키지', description: null, package_price: 20000, original_price: 20000, is_active: 0, deleted_at: null, created_at: '2026-03-26 10:00:00', updated_at: '2026-03-26 10:00:00' },
      { id: 3, hospital_id: 12, name: '지운 패키지', description: null, package_price: 1, original_price: 2, is_active: 0, deleted_at: '2026-03-27 10:00:00', created_at: '2026-03-27 10:00:00', updated_at: '2026-03-27 10:00:00' },
      { id: 4, hospital_id: 13, name: '남의 패키지', description: null, package_price: 90000, original_price: 99000, is_active: 1, deleted_at: null, created_at: '2026-03-28 10:00:00', updated_at: '2026-03-28 10:00:00' },
    ];
    items = [
      { package_id: 1, treatment_id: 10, sort_order: 1, price_option_key: null },
      { package_id: 1, treatment_id: 20, sort_order: 2, price_option_key: key100 },
      { package_id: 1, treatment_id: 30, sort_order: 3, price_option_key: null },
      { package_id: 2, treatment_id: 10, sort_order: 1, price_option_key: null },
      { package_id: 4, treatment_id: 10, sort_order: 1, price_option_key: null },
    ];
    keyColumn = true; packageTables = true; pricesTable = true;
    await boot();
  });
  afterEach(async () => {
    await app.close();
    jest.restoreAllMocks();
  });
  afterAll(() => {
    global.fetch = realFetch;
    for (const k of ['ADMIN_PANEL_ENABLED', 'ADMIN_HOSPITALS_ENABLED', 'ADMIN_HOSPITALS_WRITE', 'ADMIN_HOSPITALS_TREATMENTS', 'ADMIN_HOSPITALS_PACKAGES', 'ADMIN_HOSPITALS_PACKAGES_WRITE']) delete process.env[k];
  });

  const get = (p: string, cookie?: string) => { let r = request(app.getHttpServer()).get(p); if (cookie) r = r.set('Cookie', cookie); return r; };

  describe('switches and guards', () => {
    it('the packages switch is off by default and only the exact value 1 turns it on: 404 before anything else', async () => {
      for (const v of [undefined, '0', 'true', '']) {
        if (v === undefined) delete process.env.ADMIN_HOSPITALS_PACKAGES; else process.env.ADMIN_HOSPITALS_PACKAGES = v;
        const r = await get('/v1/hospitals/12/packages', SUPER);
        expect(r.status).toBe(404);
        expect(r.body).toEqual({ error: 'not_found' });
      }
      expect(roCalls).toHaveLength(0);
    });
    it('it also needs the treatments switch', async () => {
      process.env.ADMIN_HOSPITALS_TREATMENTS = '0';
      expect((await get('/v1/hospitals/12/packages', SUPER)).status).toBe(404);
      expect(roCalls).toHaveLength(0);
    });
    it('not signed in -> 401', async () => {
      expect((await get('/v1/hospitals/12/packages', 'PHPSESSID=nobody')).status).toBe(401);
      expect(roCalls.filter((c) => c.sql.includes('package'))).toHaveLength(0);
    });
    it('a hospital role sees only its own hospital; another, unknown or malformed id -> 404', async () => {
      expect((await get('/v1/hospitals/12/packages', HOSPITAL)).status).toBe(200);
      const other = await get('/v1/hospitals/13/packages', HOSPITAL);
      expect(other.status).toBe(404);
      expect(other.body).toEqual({ error: 'not_found' });
      for (const id of [999, 'abc', '0', '12abc']) expect((await get(`/v1/hospitals/${id}/packages`, SUPER)).status).toBe(404);
    });
    it('writes nothing and uses only SELECT with parameters, on the read pool', async () => {
      await get('/v1/hospitals/12/packages', SUPER);
      expect(rwCalls).toHaveLength(0);
      expect(roCalls.length).toBeGreaterThan(0);
      for (const c of roCalls) {
        expect(c.sql).toMatch(/^SELECT/);
        expect(c.sql).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/);
      }
    });
  });

  describe('GET /v1/hospitals/:id/packages', () => {
    it('lists the live packages of the hospital, active first, with the counted option of every treatment', async () => {
      const r = await get('/v1/hospitals/12/packages', SUPER);
      expect(r.status).toBe(200);
      expect(r.body.items.map((p: any) => p.id)).toEqual([1, 2]);
      const p = r.body.items[0];
      expect(p).toMatchObject({ name: '윤곽 풀패키지', packagePrice: 45000, originalPrice: 72000, storedOriginalPrice: 52000, discountPercent: 37.5, priceAboveTotal: false, hasUnassigned: false, isActive: true });
      // 10000 + the picked 100U option at 정가 50000 + 12000
      expect(p.currentTotal).toBe(72000);
      expect(p.treatments.map((t: any) => [t.treatmentId, t.option.effectivePrice, t.pickedKey, t.optionChanged])).toEqual([[10, 10000, null, false], [20, 50000, key100, false], [30, 12000, null, false]]);
      expect(r.body.items[1]).toMatchObject({ isActive: false, description: '' });
    });
    it('prices that went down below the package price raise priceAboveTotal; a released treatment raises hasUnassigned and keeps the stored total', async () => {
      packages[0].package_price = 80000;
      let r = await get('/v1/hospitals/12/packages', SUPER);
      expect(r.body.items[0]).toMatchObject({ originalPrice: 72000, priceAboveTotal: true, hasUnassigned: false, discountPercent: 0 });
      hts.find((h) => h.treatment_id === 30 && h.hospital_id === 12)!.is_active = 0;
      r = await get('/v1/hospitals/12/packages', SUPER);
      expect(r.body.items[0]).toMatchObject({ originalPrice: 52000, storedOriginalPrice: 52000, hasUnassigned: true, priceAboveTotal: true });
      expect(r.body.items[0].treatments.find((t: any) => t.treatmentId === 30).assigned).toBe(false);
    });
    it('the stats count the live packages only', async () => {
      const r = await get('/v1/hospitals/12/packages', SUPER);
      expect(r.body.stats).toEqual({ total: 2, active: 1, avgDiscount: expect.any(Number) });
      expect(r.body.stats.avgDiscount).toBeCloseTo((13.5 + 0) / 2, 1);
    });
    it('available: priced treatments with their options (정가) and the cheapest as the default; one without a price is flagged', async () => {
      const r = await get('/v1/hospitals/12/packages', SUPER);
      const byId = new Map<number, any>(r.body.available.map((a: any) => [a.id, a]));
      expect(byId.get(10)).toMatchObject({ priced: true, defaultKey: expect.stringMatching(/^[0-9a-f]{40}$/), defaultPrice: 10000 });
      expect(byId.get(20).options.map((o: any) => [o.key, o.effectivePrice])).toEqual([[key50, 30000], [key100, 50000]]);
      expect(byId.get(20)).toMatchObject({ defaultKey: key50, defaultPrice: 30000 });
      expect(byId.get(30)).toMatchObject({ defaultPrice: 12000 });
      expect(byId.get(30).options[0]).toMatchObject({ regularPrice: 12000, price: 10000, effectivePrice: 12000 });
      expect(byId.get(40)).toMatchObject({ priced: false, options: [], defaultKey: null, defaultPrice: 0 });
    });
    it('the other hospital\'s packages and prices never show up', async () => {
      const r = await get('/v1/hospitals/12/packages', SUPER);
      expect(JSON.stringify(r.body)).not.toContain('남의 패키지');
      expect(JSON.stringify(r.body)).not.toContain('99000');
    });
    it('canManage and writeEnabled: super admin and hospital accounts manage, any other role is refused (403); the write switch decides writeEnabled', async () => {
      const su = await get('/v1/hospitals/12/packages', SUPER);
      expect(su.body).toMatchObject({ canManage: true, writeEnabled: false });
      expect((await get('/v1/hospitals/12/packages', HOSPITAL)).body.canManage).toBe(true);
      const mgr = await get('/v1/hospitals/12/packages', MANAGER);
      expect(mgr.status).toBe(403);
      process.env.ADMIN_HOSPITALS_PACKAGES_WRITE = '1';
      expect((await get('/v1/hospitals/12/packages', SUPER)).body.writeEnabled).toBe(true);
    });
    it('a picked option that no longer exists falls back to the cheapest and is flagged', async () => {
      prices = prices.filter((p) => p.id !== 3);
      const r = await get('/v1/hospitals/12/packages', SUPER);
      const t = r.body.items[0].treatments[1];
      expect(t).toMatchObject({ optionChanged: true, pickedKey: key100 });
      expect(t.option.effectivePrice).toBe(30000);
    });
    it('a treatment the hospital no longer has stays in the package, marked as not assigned and without a price', async () => {
      hts = hts.filter((h) => h.id !== 1);
      const r = await get('/v1/hospitals/12/packages', SUPER);
      const t = r.body.items[0].treatments[0];
      expect(t).toMatchObject({ treatmentId: 10, assigned: false, option: null });
      expect(r.body.items[0].originalPrice).toBe(52000);
    });
  });

  describe('missing database parts', () => {
    it('without the package tables the page answers with an empty list', async () => {
      packageTables = false;
      const r = await get('/v1/hospitals/12/packages', SUPER);
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ items: [], count: 0, stats: { total: 0, active: 0, avgDiscount: 0 }, canManage: true });
      expect(r.body.available.length).toBeGreaterThan(0);
    });
    it('without the price_option_key column the items are read without it and the cheapest option counts', async () => {
      keyColumn = false;
      const r = await get('/v1/hospitals/12/packages', SUPER);
      expect(r.status).toBe(200);
      const t = r.body.items[0].treatments[1];
      expect(t).toMatchObject({ pickedKey: null, optionChanged: false });
      expect(t.option.effectivePrice).toBe(30000);
    });
    it('without the price table nothing is priced but the page still works', async () => {
      pricesTable = false;
      const r = await get('/v1/hospitals/12/packages', SUPER);
      expect(r.status).toBe(200);
      expect(r.body.items[0].treatments.every((t: any) => t.option === null)).toBe(true);
      expect(r.body.available.every((a: any) => a.priced === false)).toBe(true);
    });
    it('an unexpected database error is not hidden', async () => {
      const spy = jest.spyOn(roStub, 'query').mockImplementationOnce(async () => { throw dbError('ER_LOCK_DEADLOCK', 1213); });
      expect((await get('/v1/hospitals/12/packages', SUPER)).status).toBe(500);
      spy.mockRestore();
    });
  });
});
