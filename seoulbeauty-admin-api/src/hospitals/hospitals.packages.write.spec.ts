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
const JSON_HDR = { 'X-Requested-With': 'admin-next', 'Content-Type': 'application/json' };
const admin = (role: string, hospitalId: number | null = null) => ({ id: 7, username: 'boss', name: '김관리', role, hospitalId });
const dbError = (code: string, errno: number) => Object.assign(new Error(code), { code, errno });

type Call = { sql: string; values: unknown[] };
type Pkg = { id: number; hospital_id: number; name: string; description: string | null; package_price: number; original_price: number; is_active: number; deleted_at: string | null; created_at: string; updated_at: string };
type Item = { package_id: number; treatment_id: number; sort_order: number; price_option_key: string | null };
type Ht = { id: number; hospital_id: number; treatment_id: number; price_min: number; price_max: number; status: string; is_active: number };
type Price = { id: number; hospital_treatment_id: number; option_name: string; body_part: string; dosage_value: number; dosage_unit: string; regular_price: number; price: number; is_representative: number; sort_order: number };

const key50 = optionKey({ optionName: '50U', bodyPart: '', dosageValue: '50', dosageUnit: 'U' });
const key100 = optionKey({ optionName: '100U', bodyPart: '', dosageValue: '100', dosageUnit: 'U' });
const T = (treatmentId: number, optionKey?: string) => (optionKey ? { treatmentId, optionKey } : { treatmentId });

describe('admin API: hospital packages (create, change, delete)', () => {
  let app: INestApplication;
  const realFetch = global.fetch;
  const roCalls: Call[] = [];
  const rwCalls: Call[] = [];
  const txEvents: string[] = [];
  let hospitals: Record<number, string>;
  let master: { id: number; name: string; category_id: number | null; is_active: number }[];
  let hts: Ht[];
  let prices: Price[];
  let packages: Pkg[];
  let items: Item[];
  let keyColumn: boolean;
  let failItemInsertAt: number | null;
  let itemInsertCount: number;
  let hasRw: boolean;
  let nextId: number;
  let snapshot: { packages: Pkg[]; items: Item[] } | null;

  const handler = async (sql: string, values: unknown[] = []): Promise<unknown> => {
    if (sql.startsWith('SELECT id FROM gangnamunni_hospitals WHERE id = ?')) {
      const status = hospitals[values[0] as number];
      return [status && (!sql.includes("status = 'approved'") || status === 'approved') ? [{ id: values[0] }] : []];
    }
    if (sql.startsWith('SELECT id, updated_at FROM gangnamunni_hospitals WHERE id = ? LIMIT 1 FOR UPDATE')) return [hospitals[values[0] as number] ? [{ id: values[0], updated_at: 'x' }] : []];
    if (sql.startsWith('SELECT id, hospital_id, name, description')) {
      const live = packages.filter((p) => p.hospital_id === values[0] && p.deleted_at === null);
      return [live.sort((a, b) => b.is_active - a.is_active || b.created_at.localeCompare(a.created_at) || b.id - a.id)];
    }
    if (sql.startsWith('SELECT id, name, description, package_price, original_price, is_active FROM gangnamunni_treatment_packages')) {
      const [id, hid] = values as number[];
      return [packages.filter((p) => p.id === id && p.hospital_id === hid && p.deleted_at === null)];
    }
    if (sql.startsWith('SELECT id FROM gangnamunni_treatment_master WHERE id IN')) {
      return [master.filter((m) => (values as number[]).includes(m.id) && m.is_active === 0).map((m) => ({ id: m.id }))];
    }
    if (sql.startsWith('SELECT treatment_id, price_option_key FROM gangnamunni_treatment_package_items')) {
      if (!keyColumn) throw dbError('ER_BAD_FIELD_ERROR', 1054);
      return [items.filter((i) => i.package_id === values[0]).sort((a, b) => a.sort_order - b.sort_order)];
    }
    if (sql.startsWith('SELECT pi.package_id, pi.treatment_id')) {
      const [hid, ...ids] = values as number[];
      return [items.filter((i) => ids.includes(i.package_id)).sort((a, b) => a.package_id - b.package_id || a.sort_order - b.sort_order).map((i) => ({
        package_id: i.package_id, treatment_id: i.treatment_id, sort_order: i.sort_order, price_option_key: i.price_option_key,
        treatment_name: master.find((m) => m.id === i.treatment_id)?.name ?? null, category_name: '주사',
        assigned: hts.some((h) => h.hospital_id === hid && h.treatment_id === i.treatment_id && h.status === 'active' && h.is_active === 1) ? 1 : 0,
      }))];
    }
    if (sql.startsWith('SELECT COUNT(*) AS total')) {
      const live = packages.filter((p) => p.hospital_id === values[0] && p.deleted_at === null);
      return [[{ total: live.length, active_count: live.reduce((s, p) => s + p.is_active, 0), avg_discount: live.length ? 10 : null }]];
    }
    if (sql.startsWith('SELECT DISTINCT tm.id, tm.name')) {
      const ids = new Set(hts.filter((h) => h.hospital_id === values[0] && h.status === 'active' && h.is_active === 1).map((h) => h.treatment_id));
      return [master.filter((m) => ids.has(m.id) && m.is_active === 1).map((m) => ({ id: m.id, name: m.name, category_id: m.category_id, category_name: '주사', category_order: 1 }))];
    }
    if (sql.startsWith('SELECT ht.id AS ht_id')) {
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
    if (sql.startsWith('INSERT INTO gangnamunni_treatment_packages ')) {
      const [hid, name, description, price, original] = values as [number, string, string, number, number];
      packages.push({ id: nextId, hospital_id: hid, name, description, package_price: price, original_price: original, is_active: 1, deleted_at: null, created_at: '2026-12-01 10:00:00', updated_at: '2026-12-01 10:00:00' });
      return [{ insertId: nextId++, affectedRows: 1 }];
    }
    if (sql.startsWith('DELETE FROM gangnamunni_treatment_package_items')) {
      const n = items.filter((i) => i.package_id === values[0]).length;
      items = items.filter((i) => i.package_id !== values[0]);
      return [{ affectedRows: n }];
    }
    if (sql.startsWith('INSERT INTO gangnamunni_treatment_package_items')) {
      if (!keyColumn) throw dbError('ER_BAD_FIELD_ERROR', 1054);
      itemInsertCount += 1;
      if (failItemInsertAt === itemInsertCount) throw dbError('ER_LOCK_DEADLOCK', 1213);
      const [pid, tid, sort, key] = values as [number, number, number, string | null];
      items.push({ package_id: pid, treatment_id: tid, sort_order: sort, price_option_key: key });
      return [{ affectedRows: 1 }];
    }
    if (sql.startsWith('UPDATE gangnamunni_treatment_packages SET name = ?')) {
      const [name, description, price, original, id, hid] = values as [string, string, number, number, number, number];
      const p = packages.find((x) => x.id === id && x.hospital_id === hid && x.deleted_at === null);
      if (p) Object.assign(p, { name, description, package_price: price, original_price: original });
      return [{ affectedRows: p ? 1 : 0 }];
    }
    if (sql.startsWith('UPDATE gangnamunni_treatment_packages SET is_active = ?, updated_at')) {
      const [active, id, hid] = values as number[];
      const p = packages.find((x) => x.id === id && x.hospital_id === hid && x.deleted_at === null);
      if (p) p.is_active = active;
      return [{ affectedRows: p ? 1 : 0 }];
    }
    if (sql.startsWith('UPDATE gangnamunni_treatment_packages SET is_active = 0, deleted_at = NOW()')) {
      const [id, hid] = values as number[];
      const p = packages.find((x) => x.id === id && x.hospital_id === hid && x.deleted_at === null);
      if (p) Object.assign(p, { is_active: 0, deleted_at: '2026-12-01 11:00:00' });
      return [{ affectedRows: p ? 1 : 0 }];
    }
    throw new Error(`unexpected SQL: ${sql.slice(0, 90)}`);
  };

  const copy = <T>(a: T[]): T[] => a.map((x) => ({ ...x }));
  const roStub = { query: async (sql: string, values: unknown[] = []) => { roCalls.push({ sql, values }); return handler(sql, values); } };
  const rwStub = {
    get: () => (!hasRw ? null : {
      getConnection: async () => ({
        query: async (sql: string, values: unknown[] = []) => { rwCalls.push({ sql, values }); return handler(sql, values); },
        beginTransaction: async () => { txEvents.push('BEGIN'); snapshot = { packages: copy(packages), items: copy(items) }; },
        commit: async () => { txEvents.push('COMMIT'); snapshot = null; },
        rollback: async () => { txEvents.push('ROLLBACK'); if (snapshot) ({ packages, items } = snapshot); snapshot = null; },
        release: () => { txEvents.push('RELEASE'); },
      }),
    }),
  };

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
    process.env.ADMIN_HOSPITALS_PACKAGES_WRITE = '1';
    roCalls.length = 0; rwCalls.length = 0; txEvents.length = 0;
    hospitals = { 12: 'approved', 13: 'approved', 14: 'pending' };
    master = [
      { id: 10, name: '주름 보톡스', category_id: 1, is_active: 1 },
      { id: 20, name: '사각턱 보톡스', category_id: 1, is_active: 1 },
      { id: 30, name: '코어톡스 사각턱', category_id: 1, is_active: 1 },
      { id: 40, name: '가격없음', category_id: 1, is_active: 1 },
      { id: 50, name: '이 병원에 없음', category_id: 1, is_active: 1 },
    ];
    hts = [
      { id: 1, hospital_id: 12, treatment_id: 10, price_min: 0, price_max: 0, status: 'active', is_active: 1 },
      { id: 2, hospital_id: 12, treatment_id: 20, price_min: 0, price_max: 0, status: 'active', is_active: 1 },
      { id: 3, hospital_id: 12, treatment_id: 30, price_min: 0, price_max: 0, status: 'active', is_active: 1 },
      { id: 4, hospital_id: 12, treatment_id: 40, price_min: 0, price_max: 0, status: 'active', is_active: 1 },
      { id: 5, hospital_id: 13, treatment_id: 10, price_min: 0, price_max: 0, status: 'active', is_active: 1 },
      { id: 6, hospital_id: 14, treatment_id: 10, price_min: 0, price_max: 0, status: 'active', is_active: 1 },
    ];
    prices = [
      { id: 1, hospital_treatment_id: 1, option_name: '', body_part: '', dosage_value: 1, dosage_unit: '', regular_price: 10000, price: 10000, is_representative: 1, sort_order: 1 },
      { id: 2, hospital_treatment_id: 2, option_name: '50U', body_part: '', dosage_value: 50, dosage_unit: 'U', regular_price: 30000, price: 30000, is_representative: 1, sort_order: 1 },
      { id: 3, hospital_treatment_id: 2, option_name: '100U', body_part: '', dosage_value: 100, dosage_unit: 'U', regular_price: 50000, price: 45000, is_representative: 0, sort_order: 2 },
      { id: 4, hospital_treatment_id: 3, option_name: '', body_part: '', dosage_value: 1, dosage_unit: '', regular_price: 12000, price: 10000, is_representative: 1, sort_order: 1 },
      { id: 5, hospital_treatment_id: 5, option_name: '', body_part: '', dosage_value: 1, dosage_unit: '', regular_price: 99000, price: 99000, is_representative: 1, sort_order: 1 },
      { id: 6, hospital_treatment_id: 6, option_name: '', body_part: '', dosage_value: 1, dosage_unit: '', regular_price: 5000, price: 5000, is_representative: 1, sort_order: 1 },
    ];
    packages = [
      { id: 1, hospital_id: 12, name: '윤곽 풀패키지', description: '설명', package_price: 45000, original_price: 52000, is_active: 1, deleted_at: null, created_at: '2026-03-25 10:00:00', updated_at: '2026-03-25 10:00:00' },
      { id: 4, hospital_id: 13, name: '남의 패키지', description: null, package_price: 90000, original_price: 99000, is_active: 1, deleted_at: null, created_at: '2026-03-28 10:00:00', updated_at: '2026-03-28 10:00:00' },
      { id: 5, hospital_id: 12, name: '지운 패키지', description: null, package_price: 1, original_price: 2, is_active: 0, deleted_at: '2026-03-27 10:00:00', created_at: '2026-03-27 10:00:00', updated_at: '2026-03-27 10:00:00' },
    ];
    items = [
      { package_id: 1, treatment_id: 10, sort_order: 1, price_option_key: null },
      { package_id: 1, treatment_id: 20, sort_order: 2, price_option_key: key50 },
      { package_id: 1, treatment_id: 30, sort_order: 3, price_option_key: null },
      { package_id: 4, treatment_id: 10, sort_order: 1, price_option_key: null },
    ];
    keyColumn = true; failItemInsertAt = null; itemInsertCount = 0; hasRw = true; nextId = 900; snapshot = null;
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

  const send = (method: 'post' | 'patch' | 'delete', p: string, body?: unknown, cookie: string | undefined = SUPER, headers: Record<string, string> = JSON_HDR) => {
    let r = request(app.getHttpServer())[method](p);
    if (cookie) r = r.set('Cookie', cookie);
    r = r.set(headers);
    return body === undefined ? r : r.send(JSON.stringify(body));
  };
  const create = (hid: number, body: unknown, cookie?: string, headers?: Record<string, string>) => send('post', `/v1/hospitals/${hid}/packages`, body, cookie, headers);
  const patch = (hid: number, pid: number | string, body: unknown, cookie?: string) => send('patch', `/v1/hospitals/${hid}/packages/${pid}`, body, cookie);
  const del = (hid: number, pid: number | string, cookie?: string) => send('delete', `/v1/hospitals/${hid}/packages/${pid}`, undefined, cookie);
  const stored = () => ({ packages: copy(packages), items: copy(items) });
  const good = { name: '  신규 패키지 ', description: '설명', price: 45000, treatments: [T(10), T(20, key100), T(30)] };

  describe('switches, CSRF and guards', () => {
    it('the write switch is off by default (only the exact value 1 turns it on): every write route answers 404 and the read route still works', async () => {
      for (const v of [undefined, '0', 'true', '']) {
        if (v === undefined) delete process.env.ADMIN_HOSPITALS_PACKAGES_WRITE; else process.env.ADMIN_HOSPITALS_PACKAGES_WRITE = v;
        for (const r of [await create(12, good), await patch(12, 1, { isActive: false }), await del(12, 1)]) {
          expect(r.status).toBe(404);
          expect(r.body).toEqual({ error: 'not_found' });
        }
      }
      expect(rwCalls).toHaveLength(0);
      expect((await request(app.getHttpServer()).get('/v1/hospitals/12/packages').set('Cookie', SUPER)).status).toBe(200);
    });
    it('it also needs the read switch and the treatments switch', async () => {
      process.env.ADMIN_HOSPITALS_PACKAGES = '0';
      expect((await create(12, good)).status).toBe(404);
      process.env.ADMIN_HOSPITALS_PACKAGES = '1';
      process.env.ADMIN_HOSPITALS_TREATMENTS = '0';
      expect((await del(12, 1)).status).toBe(404);
      expect(rwCalls).toHaveLength(0);
    });
    it('CSRF: no marker header, no JSON type or a foreign Origin -> 403 csrf, nothing stored', async () => {
      const before = stored();
      for (const r of [
        await create(12, good, SUPER, {}),
        await create(12, good, SUPER, { 'Content-Type': 'application/json' }),
        await create(12, good, SUPER, { ...JSON_HDR, Origin: 'https://evil.example' }),
        await send('delete', '/v1/hospitals/12/packages/1', undefined, SUPER, {}),
        await send('patch', '/v1/hospitals/12/packages/1', { isActive: false }, SUPER, { 'Content-Type': 'text/plain', 'X-Requested-With': 'admin-next' }),
      ]) {
        expect(r.status).toBe(403);
        expect(r.body).toEqual({ error: 'csrf' });
      }
      expect(rwCalls).toHaveLength(0);
      expect(stored()).toEqual(before);
    });
    it('not signed in -> 401; another role -> 403 forbidden', async () => {
      expect((await create(12, good, 'PHPSESSID=nobody')).status).toBe(401);
      expect((await del(12, 1, 'PHPSESSID=nobody')).status).toBe(401);
      expect((await create(12, good, MANAGER)).status).toBe(403);
      expect(rwCalls).toHaveLength(0);
    });
    it('a hospital role works on its own hospital only; another, unknown, malformed or pending hospital -> 404', async () => {
      expect((await create(12, good, HOSPITAL)).status).toBe(200);
      for (const r of [await create(13, good, HOSPITAL), await create(999, good), await create('abc' as any, good), await create(14, good)]) {
        expect(r.status).toBe(404);
        expect(r.body).toEqual({ error: 'not_found' });
      }
      expect(packages.filter((p) => p.hospital_id !== 12 && p.id > 100)).toHaveLength(0);
    });
  });

  describe('create', () => {
    it('works the total out from the hospital\'s prices, stores the picked options and answers with the new list', async () => {
      const r = await create(12, good);
      expect(r.status).toBe(200);
      // 10000 + the picked 100U (정가 50000) + 12000
      expect(packages.find((p) => p.id === 900)).toMatchObject({ hospital_id: 12, name: '신규 패키지', description: '설명', package_price: 45000, original_price: 72000, is_active: 1, deleted_at: null });
      expect(items.filter((i) => i.package_id === 900).map((i) => [i.treatment_id, i.sort_order, i.price_option_key])).toEqual([[10, 1, null], [20, 2, key100], [30, 3, null]]);
      expect(r.body.id).toBe(900);
      expect(r.body.items.find((p: any) => p.id === 900)).toMatchObject({ packagePrice: 45000, originalPrice: 72000, currentTotal: 72000, discountPercent: 37.5 });
      expect(txEvents).toEqual(['BEGIN', 'COMMIT', 'RELEASE']);
    });
    it('without a picked option the cheapest counts: 10000 + 30000 + 12000 = 52000, a package price of 45000 is 13.5% off', async () => {
      const r = await create(12, { ...good, treatments: [T(10), T(20), T(30)] });
      expect(r.status).toBe(200);
      expect(packages.find((p) => p.id === 900)).toMatchObject({ original_price: 52000, package_price: 45000 });
      expect(r.body.items.find((p: any) => p.id === 900).discountPercent).toBe(13.5);
    });
    it('a package price equal to the total is fine, one above it is refused with the total', async () => {
      expect((await create(12, { ...good, treatments: [T(10), T(20), T(30)], price: 52000 })).status).toBe(200);
      const before = stored();
      const r = await create(12, { ...good, treatments: [T(10), T(20), T(30)], price: 52001 });
      expect(r.status).toBe(400);
      expect(r.body).toEqual({ error: 'price_above_total', total: 52000 });
      expect(stored()).toEqual(before);
    });
    it.each([
      ['a treatment without a price', [T(10), T(40)], 'missing_price'],
      ['a treatment the hospital does not have', [T(10), T(50)], 'invalid_treatment'],
      ['a treatment that does not exist', [T(10), T(999)], 'invalid_treatment'],
      ['a picked option that does not exist', [T(10, key100)], 'invalid_option'],
    ])('%s -> 400 %s, nothing stored', async (_n, treatments, error) => {
      const before = stored();
      const r = await create(12, { ...good, treatments });
      expect(r.status).toBe(400);
      expect(r.body).toEqual({ error });
      expect(stored()).toEqual(before);
      expect(txEvents).toEqual(['BEGIN', 'ROLLBACK', 'RELEASE']);
    });
    it('a bad body -> 400 with the field, before anything is read or written', async () => {
      const before = stored();
      for (const [body, expected] of [
        [{ ...good, name: '  ' }, { error: 'invalid_field', field: 'name' }],
        [{ ...good, price: 0 }, { error: 'invalid_field', field: 'price' }],
        [{ ...good, price: '45000' }, { error: 'invalid_field', field: 'price' }],
        [{ ...good, description: 3 }, { error: 'invalid_field', field: 'description' }],
        [{ ...good, treatments: [] }, { error: 'no_treatments' }],
        [{ ...good, treatments: [10] }, { error: 'invalid_field', field: 'treatments' }],
        [{ ...good, treatments: [{ treatmentId: 10, optionKey: 'nope' }] }, { error: 'invalid_field', field: 'treatments' }],
        [[], { error: 'invalid_field' }],
      ] as [unknown, unknown][]) {
        const r = await create(12, body);
        expect(r.status).toBe(400);
        expect(r.body).toEqual(expected);
      }
      expect(rwCalls).toHaveLength(0);
      expect(stored()).toEqual(before);
    });
    it('the client never sets the total, the hospital or the state', async () => {
      const r = await create(12, { ...good, treatments: [T(10), T(20), T(30)], originalPrice: 1, original_price: 1, hospitalId: 13, hospital_id: 13, isActive: false, is_active: 0, id: 5 });
      expect(r.status).toBe(200);
      expect(packages.find((p) => p.id === 900)).toMatchObject({ hospital_id: 12, original_price: 52000, is_active: 1 });
      expect(packages.find((p) => p.id === 5)).toMatchObject({ hospital_id: 12, name: '지운 패키지' });
    });
    it('an error in the middle of the items rolls everything back', async () => {
      failItemInsertAt = 2;
      const before = stored();
      const r = await create(12, good);
      expect(r.status).toBe(500);
      expect(stored()).toEqual(before);
      expect(txEvents).toEqual(['BEGIN', 'ROLLBACK', 'RELEASE']);
    });
    it('without the price_option_key column -> 503 option_column_unavailable and nothing stored', async () => {
      keyColumn = false;
      const before = stored();
      const r = await create(12, good);
      expect(r.status).toBe(503);
      expect(r.body).toEqual({ error: 'option_column_unavailable' });
      expect(stored()).toEqual(before);
    });
    it('without a write user -> 503 write_unavailable', async () => {
      hasRw = false;
      const r = await create(12, good);
      expect(r.status).toBe(503);
      expect(r.body).toEqual({ error: 'write_unavailable' });
    });
    it('a missing right or table of the write user -> 503 write_unavailable and a rollback', async () => {
      const spy = jest.spyOn(rwStub, 'get').mockReturnValue({ getConnection: async () => ({
        query: async (sql: string, values: unknown[] = []) => { if (sql.startsWith('INSERT INTO gangnamunni_treatment_packages')) throw dbError('ER_TABLEACCESS_DENIED_ERROR', 1142); return handler(sql, values); },
        beginTransaction: async () => { txEvents.push('BEGIN'); }, commit: async () => { txEvents.push('COMMIT'); }, rollback: async () => { txEvents.push('ROLLBACK'); }, release: () => undefined,
      }) } as any);
      const r = await create(12, good);
      expect(r.status).toBe(503);
      expect(r.body).toEqual({ error: 'write_unavailable' });
      expect(txEvents).toEqual(['BEGIN', 'ROLLBACK']);
      spy.mockRestore();
    });
    it('writes only through the write pool, with parameters', async () => {
      await create(12, good);
      expect(roCalls.every((c) => /^SELECT/.test(c.sql))).toBe(true);
      expect(rwCalls.some((c) => c.sql.startsWith('INSERT INTO gangnamunni_treatment_packages'))).toBe(true);
      for (const c of [...roCalls, ...rwCalls]) expect(c.sql).not.toContain('신규');
    });
  });

  describe('update', () => {
    it('a new price works the total out again from today\'s prices (here the stored option 50U: 10000 + 30000 + 12000)', async () => {
      packages[0].original_price = 1;
      const r = await patch(12, 1, { price: 50000 });
      expect(r.status).toBe(200);
      expect(packages[0]).toMatchObject({ package_price: 50000, original_price: 52000, name: '윤곽 풀패키지' });
      expect(r.body.items.find((p: any) => p.id === 1)).toMatchObject({ packagePrice: 50000, originalPrice: 52000 });
    });
    it('a new price above the total -> 400 and nothing changes', async () => {
      const before = stored();
      const r = await patch(12, 1, { price: 52001 });
      expect(r.status).toBe(400);
      expect(r.body).toEqual({ error: 'price_above_total', total: 52000 });
      expect(stored()).toEqual(before);
    });
    it('a new treatment list replaces the items and the picked options and works the total out again', async () => {
      const r = await patch(12, 1, { treatments: [T(20, key100), T(10)], price: 40000 });
      expect(r.status).toBe(200);
      expect(items.filter((i) => i.package_id === 1).map((i) => [i.treatment_id, i.sort_order, i.price_option_key])).toEqual([[20, 1, key100], [10, 2, null]]);
      expect(packages[0]).toMatchObject({ package_price: 40000, original_price: 60000 });
      expect(items.filter((i) => i.package_id === 4)).toHaveLength(1);
    });
    it('a master treatment that is switched off cannot newly join a package, but one already in it stays', async () => {
      master.find((m) => m.id === 40)!.is_active = 0;
      master.find((m) => m.id === 30)!.is_active = 0;
      let before = stored();
      let r = await patch(12, 1, { treatments: [T(10), T(40)], price: 5000 });
      expect(r.status).toBe(400);
      expect(r.body).toEqual({ error: 'invalid_treatment' });
      expect(stored()).toEqual(before);
      r = await create(12, { ...good, treatments: [T(10), T(30)] });
      expect(r.status).toBe(400);
      expect(r.body).toEqual({ error: 'invalid_treatment' });
      before = stored();
      r = await patch(12, 1, { treatments: [T(10), T(30)], price: 20000 });
      expect(r.status).toBe(200);
    });
    it('a new treatment list is checked against the unchanged price', async () => {
      const before = stored();
      const r = await patch(12, 1, { treatments: [T(10)] });
      expect(r.status).toBe(400);
      expect(r.body).toEqual({ error: 'price_above_total', total: 10000 });
      expect(stored()).toEqual(before);
    });
    it('a picked option that is gone on a price-only change counts as the cheapest; the stored items are not touched', async () => {
      prices = prices.filter((p) => p.id !== 2);
      const r = await patch(12, 1, { price: 40000 });
      expect(r.status).toBe(200);
      // 50U is gone -> what is left of treatment 20 is 100U (정가 50000)
      expect(packages[0]).toMatchObject({ package_price: 40000, original_price: 72000 });
      expect(items.find((i) => i.package_id === 1 && i.treatment_id === 20)!.price_option_key).toBe(key50);
    });
    it('name, description and the active state alone never touch the stored total, even when prices moved', async () => {
      prices.find((p) => p.id === 1)!.regular_price = 1;
      prices.find((p) => p.id === 1)!.price = 1;
      const r = await patch(12, 1, { name: ' 새 이름 ', description: '' });
      expect(r.status).toBe(200);
      expect(packages[0]).toMatchObject({ name: '새 이름', description: '', package_price: 45000, original_price: 52000 });
      expect((await patch(12, 1, { isActive: false })).status).toBe(200);
      expect(packages[0]).toMatchObject({ is_active: 0, original_price: 52000 });
      expect((await patch(12, 1, { isActive: false })).status).toBe(200);
      expect((await patch(12, 1, { isActive: true })).body.items[0]).toMatchObject({ id: 1, isActive: true });
      expect(rwCalls.some((c) => c.sql.startsWith('SELECT ht.id AS ht_id'))).toBe(false);
    });
    it('a package of another hospital, a deleted one or an unknown one -> 404 and nothing changes', async () => {
      const before = stored();
      for (const pid of [4, 5, 999, 'abc', '0']) {
        const r = await patch(12, pid, { name: 'x' });
        expect(r.status).toBe(404);
        expect(r.body).toEqual({ error: 'not_found' });
      }
      expect((await patch(13, 1, { name: 'x' }, HOSPITAL)).status).toBe(404);
      expect(stored()).toEqual(before);
    });
    it('a hospital role may change its own package but not reach another hospital\'s', async () => {
      expect((await patch(12, 1, { name: '병원 수정' }, HOSPITAL)).status).toBe(200);
      expect(packages[0].name).toBe('병원 수정');
      expect((await patch(13, 4, { name: '침입' }, HOSPITAL)).status).toBe(404);
      expect(packages.find((p) => p.id === 4)!.name).toBe('남의 패키지');
    });
    it('without the price_option_key column a price-only change -> 503 option_column_unavailable and a rollback, nothing changes', async () => {
      keyColumn = false;
      const before = stored();
      const r = await patch(12, 1, { price: 40000 });
      expect(r.status).toBe(503);
      expect(r.body).toEqual({ error: 'option_column_unavailable' });
      expect(stored()).toEqual(before);
      expect(txEvents).toEqual(['BEGIN', 'ROLLBACK', 'RELEASE']);
      // a change that never touches the items still works
      keyColumn = false;
      expect((await patch(12, 1, { name: '이름만' })).status).toBe(200);
    });
    it('a bad or empty body -> 400', async () => {
      const before = stored();
      for (const [body, expected] of [
        [{}, { error: 'invalid_field' }],
        [{ isActive: 1 }, { error: 'invalid_field', field: 'isActive' }],
        [{ name: '' }, { error: 'invalid_field', field: 'name' }],
        [{ price: -1 }, { error: 'invalid_field', field: 'price' }],
        [{ treatments: [] }, { error: 'no_treatments' }],
      ] as [unknown, unknown][]) {
        const r = await patch(12, 1, body);
        expect(r.status).toBe(400);
        expect(r.body).toEqual(expected);
      }
      expect(stored()).toEqual(before);
    });
    it('an error while the items are replaced restores the old items and the old package', async () => {
      failItemInsertAt = 2;
      const before = stored();
      const r = await patch(12, 1, { treatments: [T(10), T(20), T(30)], price: 40000, name: '바뀜' });
      expect(r.status).toBe(500);
      expect(stored()).toEqual(before);
      expect(txEvents).toEqual(['BEGIN', 'ROLLBACK', 'RELEASE']);
    });
  });

  describe('delete', () => {
    it('a soft delete: the package leaves every list, its rows stay, a second delete is 404', async () => {
      const r = await del(12, 1);
      expect(r.status).toBe(200);
      expect(r.body.removed).toBe(true);
      expect(r.body.items.map((p: any) => p.id)).toEqual([]);
      expect(packages[0]).toMatchObject({ is_active: 0, deleted_at: expect.any(String) });
      expect(items.filter((i) => i.package_id === 1)).toHaveLength(3);
      expect(rwCalls.some((c) => /^DELETE/.test(c.sql))).toBe(false);
      expect((await del(12, 1)).status).toBe(404);
    });
    it('another hospital\'s package, a deleted one or an unknown id -> 404, nothing changes', async () => {
      const before = stored();
      for (const pid of [4, 5, 999, 'abc']) expect((await del(12, pid)).status).toBe(404);
      expect((await del(13, 4, HOSPITAL)).status).toBe(404);
      expect(stored()).toEqual(before);
    });
  });
});
