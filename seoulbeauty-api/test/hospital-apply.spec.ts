import { Test } from '@nestjs/testing';
import { Global, INestApplication, Module } from '@nestjs/common';
import request from 'supertest';
import { DB } from '../src/db/db.module';
import { HospitalApplyModule } from '../src/hospital-apply/hospital-apply.module';
import { appliedBy, categoriesJson, cleanIp, duplicateQuery, formatPhone, insertQuery, isBot, parseApplication, recentByIpQuery, RATE_ERROR, SYSTEM_ERROR } from '../src/hospital-apply/hospital-apply.logic';

const XHR = { 'X-Requested-With': 'XMLHttpRequest' };
const GOOD = {
  hospitalName: ' 서울미녀피부과의원 ', department: '피부과·성형외과', sido: '서울특별시', addressDetail: '강남구 선릉로 612', manager: '홍길동 / 실장',
  phone: '01012345678', email: 'clinic@example.com', memo: '오후에 연락 주세요', privacyAgree: true, website: '',
};

describe('hospital application logic', () => {
  it('phone: mobile numbers only, stored with hyphens', () => {
    expect(formatPhone('01012345678')).toBe('010-1234-5678');
    expect(formatPhone('010-1234-5678')).toBe('010-1234-5678');
    expect(formatPhone('011 123 4567')).toBe('011-123-4567');
    for (const bad of ['', '0212345678', '0101234567890', '010-12-5678', 'abc']) expect(formatPhone(bad)).toBeNull();
  });
  it('parse: trims and returns the stored shape', () => {
    expect(parseApplication(GOOD)).toEqual({ ok: true, value: {
      hospitalName: '서울미녀피부과의원', department: '피부과·성형외과', sido: '서울특별시', addressDetail: '강남구 선릉로 612', manager: '홍길동 / 실장',
      phone: '010-1234-5678', email: 'clinic@example.com', memo: '오후에 연락 주세요' } });
  });
  it('parse: the first wrong field is reported, in form order', () => {
    const field = (patch: Record<string, unknown>) => { const r = parseApplication({ ...GOOD, ...patch }); return r.ok ? null : r.field; };
    expect(field({ hospitalName: '' })).toBe('hospitalName');
    expect(field({ hospitalName: '가'.repeat(101) })).toBe('hospitalName');
    expect(field({ hospitalName: '가'.repeat(100) })).toBeNull();
    expect(field({ department: '내과' })).toBe('department');
    expect(field({ sido: '서울' })).toBe('sido');
    expect(field({ addressDetail: 'a'.repeat(201) })).toBe('addressDetail');
    expect(field({ manager: ' ' })).toBe('manager');
    expect(field({ manager: '가'.repeat(51) })).toBe('manager');
    expect(field({ phone: '02-123-4567' })).toBe('phone');
    for (const email of ['', 'a@b', 'a b@c.kr', 'a@b..kr', 'a@b.kr\nBcc: x@y.kr', '<a@b.kr>', 'a..b@c.kr', '.a@c.kr', 'a.@c.kr', `${'a'.repeat(65)}@b.kr`, `a@${'b'.repeat(60)}.${'c'.repeat(60)}.${'d'.repeat(28)}.kr`]) expect(field({ email })).toBe('email');
    for (const email of ['a.b-c+tag@clinic.co.kr', `${'a'.repeat(64)}@b.kr`]) expect(field({ email })).toBeNull();
    expect(field({ memo: '가'.repeat(2001) })).toBe('memo');
    for (const privacyAgree of [false, undefined, '1', 1]) expect(field({ privacyAgree })).toBe('privacyAgree');
    expect(field({ hospitalName: '', phone: 'x' })).toBe('hospitalName');
  });
  it('parse: a body that is not an object, or fields that are not text, fail as empty', () => {
    for (const body of [null, 'x', 1, [], [GOOD]]) expect(parseApplication(body)).toMatchObject({ ok: false, field: 'hospitalName' });
    expect(parseApplication({ ...GOOD, hospitalName: { a: 1 } })).toMatchObject({ ok: false, field: 'hospitalName' });
    expect(parseApplication({ ...GOOD, memo: ['x'], addressDetail: 5 })).toMatchObject({ ok: true, value: { memo: '', addressDetail: '' } });
  });
  it('hidden field, address, categories, mark', () => {
    expect(isBot({ website: 'http://x' })).toBe(true);
    expect([isBot({ website: ' ' }), isBot({}), isBot(null), isBot({ website: 1 })]).toEqual([false, false, false, false]);
    expect(cleanIp('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect(cleanIp('2001:db8::1')).toBe('2001:db8::1');
    const long = cleanIp('2001:0db8:85a3:0000:0000:8a2e:0370:7334');
    expect(long).toBe('2001:0db8:85a3:0000:0000:8a2e:037');
    expect(appliedBy(long).length).toBeLessThanOrEqual(50);
    for (const bad of ['', "1.2.3.4' OR 1", 'unknown', '1.2.3.4%']) expect(cleanIp(bad)).toBe('0.0.0.0');
    expect(categoriesJson('피부과·성형외과')).toBe('["피부과","성형외과"]');
    expect(categoriesJson('치과')).toBe('["치과"]');
    expect(appliedBy('203.0.113.7', new Date(1_800_000_000_500))).toBe('about_203.0.113.7_1800000000');
  });
  it('queries: values are bound, the address pattern matches that address only', () => {
    expect(recentByIpQuery('1.2.3.4').values).toEqual(['about\\_1.2.3.4\\_%']);
    expect(recentByIpQuery('1.2.3.4').sql).toContain('applied_by LIKE ? AND applied_at > DATE_SUB(NOW(), INTERVAL 10 MINUTE)');
    expect(duplicateQuery('A@b.kr')).toEqual({ sql: "SELECT status FROM gangnamunni_hospitals WHERE LOWER(email) = LOWER(?) AND status IN ('pending','approved') LIMIT 1", values: ['A@b.kr'] });
    const r = parseApplication(GOOD);
    if (!r.ok) throw new Error('fixture');
    const q = insertQuery(r.value, 'about_1.2.3.4_1');
    expect(q.sql.match(/\?/g)).toHaveLength(q.values.length);
    expect(q.sql).toContain("'pending', 0, 'none', 0");
    expect(q.values).toEqual(['서울미녀피부과의원', '010-1234-5678', '010-1234-5678', 'clinic@example.com', '홍길동 / 실장', '서울특별시 강남구 선릉로 612', '["피부과","성형외과"]', '오후에 연락 주세요', 'about_1.2.3.4_1']);
    expect(insertQuery({ ...r.value, addressDetail: '' }, 'x').values[5]).toBe('서울특별시');
  });
});

describe('POST /v1/hospital-apply', () => {
  let app: INestApplication;
  let calls: { sql: string; args: unknown[] }[] = [];
  let recent = 0;
  let duplicate: string | null = null;
  let fail = false;
  const build = async () => {
    @Global() @Module({ providers: [{ provide: DB, useValue: { query: async (sql: string, args: unknown[] = []) => {
      calls.push({ sql, args });
      if (fail) throw new Error('db down');
      if (sql.includes('COUNT(*)')) return [[{ n: recent }], []];
      if (sql.startsWith('SELECT status')) return [duplicate ? [{ status: duplicate }] : [], []];
      return [{ affectedRows: 1, insertId: 77 }, []];
    } } }], exports: [DB] })
    class FakeDb {}
    const mod = await Test.createTestingModule({ imports: [FakeDb, HospitalApplyModule] }).compile();
    app = mod.createNestApplication();
    await app.init();
  };
  // A fresh application per test: the per-address attempt window lives in the service.
  beforeEach(async () => { calls = []; recent = 0; duplicate = null; fail = false; process.env.HOSPITAL_APPLY_ENABLED = '1'; await build(); });
  afterEach(async () => { await app.close(); });
  afterAll(() => { delete process.env.HOSPITAL_APPLY_ENABLED; });
  const post = (body: unknown, headers: Record<string, string> = XHR) => request(app.getHttpServer()).post('/v1/hospital-apply').set(headers).send(body as object);
  const inserts = () => calls.filter((c) => c.sql.startsWith('INSERT'));

  it('switch off: 404 before anything else, nothing is read', async () => {
    process.env.HOSPITAL_APPLY_ENABLED = '0';
    await post(GOOD, {}).expect(404);
    delete process.env.HOSPITAL_APPLY_ENABLED;
    await post(GOOD).expect(404);
    expect(calls).toHaveLength(0);
  });
  it('same-origin only', async () => {
    await post(GOOD, {}).expect(403);
    await post(GOOD, { ...XHR, Origin: 'https://evil.example' }).expect(403);
    expect(calls).toHaveLength(0);
  });
  it('stores a pending hospital and answers with the summary', async () => {
    const res = await post(GOOD).expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({ success: true, summary: { hospitalName: '서울미녀피부과의원', department: '피부과·성형외과', sido: '서울특별시', manager: '홍길동 / 실장', phone: '010-1234-5678' } });
    expect(inserts()).toHaveLength(1);
    expect(inserts()[0].sql).toContain('INSERT INTO gangnamunni_hospitals');
    expect(String(inserts()[0].args[8])).toMatch(/^about_[0-9a-f:.]+_\d+$/);
  });
  it('wrong input: 400 with the field and the sentence, the database is not touched', async () => {
    const res = await post({ ...GOOD, phone: '123' }).expect(400);
    expect(res.body).toEqual({ success: false, field: 'phone', message: '연락처를 010-0000-0000 형식으로 입력해 주세요.' });
    await post('not json at all').expect(400);
    expect(calls).toHaveLength(0);
  });
  it('hidden field filled: looks like success, nothing is stored', async () => {
    const res = await post({ ...GOOD, website: 'http://spam.example' }).expect(200);
    expect(res.body).toEqual({ success: true, summary: null });
    expect(calls).toHaveLength(0);
  });
  it('three stored applications from the address in ten minutes: 429', async () => {
    recent = 2;
    await post(GOOD).expect(200);
    expect(inserts()).toHaveLength(1);
    calls = [];
    recent = 3;
    const res = await post(GOOD).expect(429);
    expect(res.body).toEqual({ success: false, message: RATE_ERROR });
    expect(inserts()).toHaveLength(0);
  });
  it('an e-mail that waits for review or is approved: 409', async () => {
    duplicate = 'pending';
    expect((await post(GOOD).expect(409)).body).toMatchObject({ success: false, field: 'email', message: '이미 심사 중인 이메일이에요. 담당자 연락을 기다려 주세요.' });
    duplicate = 'approved';
    expect((await post(GOOD).expect(409)).body.message).toContain('이미 입점이 완료된 이메일');
    expect(inserts()).toHaveLength(0);
  });
  it('database failure: 503 with the retry sentence, no details', async () => {
    fail = true;
    const res = await post(GOOD).expect(503);
    expect(res.body).toEqual({ success: false, message: SYSTEM_ERROR });
    expect(JSON.stringify(res.body)).not.toContain('db down');
  });
  it('more than ten complete forms from one address in ten minutes: 429 without reading the database', async () => {
    duplicate = 'pending';
    for (let i = 0; i < 10; i++) await post(GOOD).expect(409);
    calls = [];
    await post(GOOD).expect(429);
    expect(calls).toHaveLength(0);
  });
});
