import { Test } from '@nestjs/testing';
import { Global, INestApplication, Module } from '@nestjs/common';
import request from 'supertest';
import { DB } from '../src/db/db.module';
import { SignupFunnelModule } from '../src/signup-funnel/signup-funnel.module';
import { GlobalLimiter, parseFunnelEvent, SIGNUP_STEPS, VisitorLimiter } from '../src/signup-funnel/signup-funnel.logic';

const XHR = { 'X-Requested-With': 'XMLHttpRequest' };
const V1 = '3f9a1c52-7b1e-4d0a-9c3e-0a1b2c3d4e5f';
const V2 = '8d2e6f10-1a2b-4c3d-8e4f-5a6b7c8d9e0f';
const tick = () => new Promise((r) => setImmediate(r));

describe('signup funnel logic', () => {
  it('steps are numbered 1..5 in flow order', () => {
    expect(Object.values(SIGNUP_STEPS)).toEqual([1, 2, 3, 4, 5]);
  });
  it('parse: whitelist only', () => {
    expect(parseFunnelEvent({ step: 'code_send', visitorId: V1, platform: 'app' })).toEqual({ step: 2, visitorId: V1, method: 'email', platform: 'app' });
    expect(parseFunnelEvent({ step: 'page_enter', visitorId: V1.toUpperCase(), platform: 'ios' })).toEqual({ step: 1, visitorId: V1, method: 'email', platform: 'web' });
    for (const bad of [null, 'x', 1, {}, { step: 'nope', visitorId: V1 }, { step: 'constructor', visitorId: V1 }, { step: 'page_enter' }, { step: 'page_enter', visitorId: 'not-a-uuid' }, { step: 1, visitorId: V1 }, { step: 'page_enter', visitorId: `${V1}x` }]) {
      expect(parseFunnelEvent(bad)).toBeNull();
    }
  });
  it('limiter: max per visitor per window, then opens again', () => {
    const l = new VisitorLimiter(3, 1000);
    expect([1, 2, 3, 4].map(() => l.allow(V1, 0))).toEqual([true, true, true, false]);
    expect(l.allow(V2, 0)).toBe(true);
    expect(l.allow(V1, 1001)).toBe(true);
  });
});

describe('flood limits', () => {
  it('visitor table is capped: fresh ids are refused once it is full of live ids, expired ones make room', () => {
    const l = new VisitorLimiter(40, 1000, 3);
    expect(['a', 'b', 'c', 'd'].map((id) => l.allow(id, 0))).toEqual([true, true, true, false]);
    expect(l.allow('a', 1)).toBe(true); // a known visitor still counts normally
    expect(l.allow('d', 1001)).toBe(true); // window passed: room again
  });
  it('global cap per minute, then opens again', () => {
    const g = new GlobalLimiter(3);
    expect([1, 2, 3, 4].map(() => g.allow(0))).toEqual([true, true, true, false]);
    expect(g.allow(60_001)).toBe(true);
  });
});

describe('POST /v1/analytics/signup-funnel', () => {
  let app: INestApplication;
  let calls: { sql: string; args: unknown[] }[] = [];
  let fail = false;
  beforeAll(async () => {
    @Global() @Module({ providers: [{ provide: DB, useValue: { query: async (sql: string, args: unknown[] = []) => { calls.push({ sql, args }); if (fail) throw new Error('db down'); return [{ affectedRows: 1 }, []]; } } }], exports: [DB] }) class FakeDb {}
    const mod = await Test.createTestingModule({ imports: [FakeDb, SignupFunnelModule] }).compile();
    app = mod.createNestApplication();
    await app.init();
  });
  afterAll(async () => { await app.close(); });
  beforeEach(() => { calls = []; fail = false; process.env.SIGNUP_FUNNEL_ENABLED = '1'; });
  afterAll(() => { delete process.env.SIGNUP_FUNNEL_ENABLED; });
  const post = (body: unknown, headers: Record<string, string> = XHR) => request(app.getHttpServer()).post('/v1/analytics/signup-funnel').set(headers).send(body as object);

  it('same-origin header is required', async () => {
    await post({ step: 'page_enter', visitorId: V1 }, {}).expect(403);
    expect(calls).toHaveLength(0);
  });
  it('off by default: 204 and nothing stored', async () => {
    delete process.env.SIGNUP_FUNNEL_ENABLED;
    await post({ step: 'page_enter', visitorId: V1 }).expect(204);
    await tick();
    expect(calls).toHaveLength(0);
  });
  it('on: one parameterised INSERT, 204, no body, no cache', async () => {
    const r = await post({ step: 'submit_click', visitorId: V1, platform: 'app' }).expect(204);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.text).toBe('');
    await tick();
    expect(calls).toHaveLength(1);
    expect(calls[0].sql).toBe('INSERT INTO gangnamunni_signup_funnel (flow, visitor_id, step, method, platform) VALUES (?, ?, ?, ?, ?)');
    expect(calls[0].args).toEqual(['signup', V1, 4, 'email', 'app']);
  });
  it('invalid input: still 204, nothing stored (no SQL built from the body)', async () => {
    await post({ step: "1; DROP TABLE x", visitorId: V1 }).expect(204);
    await post({ step: 'page_enter', visitorId: "x'); --" }).expect(204);
    await post('garbage').expect(204);
    await tick();
    expect(calls).toHaveLength(0);
  });
  it('a failing insert never fails the request', async () => {
    fail = true;
    await post({ step: 'code_entered', visitorId: V2 }).expect(204);
    await tick();
    expect(calls).toHaveLength(1);
  });
  it('per visitor flood is cut', async () => {
    const v = '11111111-2222-4333-8444-555555555555';
    for (let i = 0; i < 45; i++) await post({ step: 'page_enter', visitorId: v }).expect(204);
    await tick();
    expect(calls.length).toBe(40);
  });
});
