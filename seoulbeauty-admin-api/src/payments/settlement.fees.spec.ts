import { PaymentFeesService } from './payment-fees.service';

const ACTOR = { id: 7, username: 'boss', role: 'super_admin' };
const inDays = (n: number) => new Date(Date.now() + 9 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);

function make(rows: Record<string, unknown>[]) {
  const ro = { query: jest.fn(async () => [rows]) };
  const writes: { sql: string; values: unknown[] }[] = [];
  const q = async (sql: string, values: unknown[] = []) => {
    writes.push({ sql, values });
    if (/^SELECT effective_from/.test(sql)) return [[]];
    if (/^INSERT/.test(sql)) return [{ insertId: 9, affectedRows: 1 }];
    return [[]];
  };
  const rw = { get: () => ({ query: jest.fn(q), getConnection: async () => ({ query: q, beginTransaction: async () => undefined, commit: async () => undefined, rollback: async () => undefined, release: () => undefined }) }) };
  return { svc: new PaymentFeesService(ro as never, rw as never), ro, writes };
}
const OLD = { ...process.env };
afterEach(() => { process.env = { ...OLD }; });
const on = () => { process.env.ADMIN_PAYMENTS_ENABLED = '1'; process.env.ADMIN_PAYMENTS_FEES = '1'; process.env.ADMIN_SETTLEMENT = '1'; };

describe('fee rates with the settlement switch', () => {
  it('off: the old answer, no end date column read, no alerts', async () => {
    const { svc, ro } = make([{ id: 1, pay_method: 'card', rate_bp: 143, effective_from: '2026-01-01', created_by_name: 'boss', created_at: 'x' }]);
    const r = await svc.list(true);
    expect((ro.query.mock.calls as unknown as [string][])[0][0]).not.toMatch(/valid_until/);
    expect(r).not.toHaveProperty('alerts');
    expect(r.items[0]).not.toHaveProperty('validUntil');
  });
  it('on: returns the end date and a red alert for super admins when the period is about to end', async () => {
    on();
    process.env.ADMIN_FEE_ALERT_DAYS = '60'; // the old setting is no longer read: the warning is fixed at 14 days
    const { svc, ro } = make([{ id: 1, pay_method: 'bank_transfer', rate_bp: 100, effective_from: '2026-01-01', valid_until: inDays(10), created_by_name: 'boss', created_at: 'x' }]);
    const r = await svc.list(true);
    expect((ro.query.mock.calls as unknown as [string][])[0][0]).toMatch(/valid_until/);
    expect(r.items[0].validUntil).toBe(inDays(10));
    expect(r.alerts).toEqual([{ payMethod: 'bank_transfer', rateBp: 100, validUntil: inDays(10), daysLeft: 10, level: 'urgent' }]);
    expect(r.alertDays).toEqual([14]);
    const far = make([{ id: 1, pay_method: 'bank_transfer', rate_bp: 100, effective_from: '2026-01-01', valid_until: inDays(20), created_by_name: 'boss', created_at: 'x' }]);
    expect((await far.svc.list(true)).alerts).toEqual([]); // 20 days away: not yet
    const hospital = await svc.list(false); // hospital accounts get none
    expect(hospital.alerts).toBeUndefined();
    expect(hospital).not.toHaveProperty('alertDays');
  });
  it('on: a new rate may carry the end date of its confirmed period', async () => {
    on();
    const { svc, writes } = make([]);
    const r = await svc.create(ACTOR, { payMethod: 'card', rateBp: 150, effectiveFrom: inDays(5), validUntil: inDays(200) });
    const ins = writes.find((w) => /^INSERT/.test(w.sql))!;
    expect(ins.sql).toMatch(/valid_until/);
    expect(ins.values).toEqual(['card', 150, inDays(5), inDays(200), 7, 'boss']);
    expect(r.item.validUntil).toBe(inDays(200));
  });
  it('off: validUntil in the body is refused as an unknown field', async () => {
    const { svc } = make([]);
    await expect(svc.create(ACTOR, { payMethod: 'card', rateBp: 150, effectiveFrom: inDays(5), validUntil: inDays(200) })).rejects.toMatchObject({ response: { errors: { validUntil: 'unknown_field' } } });
  });
});
