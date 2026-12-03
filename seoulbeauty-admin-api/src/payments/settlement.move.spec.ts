import { SettlementMoveService } from './settlement.move.service';

type Call = { sql: string; values: unknown[] };
function makeService(opts: { lock?: number; candidates?: Record<string, unknown>[]; rates?: Record<string, unknown>[]; releaseFails?: boolean } = {}) {
  const calls: Call[] = [];
  const events: string[] = [];
  const conn = {
    query: jest.fn(async (sql: string, values: unknown[] = []) => {
      calls.push({ sql, values });
      if (/GET_LOCK/.test(sql)) return [[{ acquired: opts.lock ?? 1 }]];
      if (/RELEASE_LOCK/.test(sql)) { if (opts.releaseFails) throw new Error('gone'); return [[{ r: 1 }]]; }
      if (/FROM gangnamunni_payment_fee_rates/.test(sql)) return [opts.rates ?? [{ pay_method: 'card', rate_bp: 143, effective_from: '2026-08-14', valid_until: '2027-02-13' }]];
      if (/FROM gangnamunni_platform_payments/.test(sql)) return [opts.candidates ?? []];
      if (/^INSERT IGNORE/.test(sql)) return [{ affectedRows: (values[0] as unknown[]).length }];
      return [[]];
    }),
    beginTransaction: async () => { events.push('BEGIN'); }, commit: async () => { events.push('COMMIT'); }, rollback: async () => { events.push('ROLLBACK'); },
    release: () => { events.push('RELEASE'); }, destroy: () => { events.push('DESTROY'); },
  };
  const svc = new SettlementMoveService({ get: () => ({ query: jest.fn(), getConnection: async () => conn }) } as never);
  return { svc, calls, events };
}
const row = (id: number, o: Record<string, unknown> = {}) => ({ id, hospital_id: 5, pay_method: 'card', amount: 1000000, refunded_amount: 0, points: 0, ...o });

describe('settlement move job (A -> B)', () => {
  it('fixes the fee of each candidate and writes them in one insert inside a transaction', async () => {
    const { svc, calls, events } = makeService({ candidates: [row(1), row(2, { pay_method: '' }), row(3, { pay_method: 'bank_transfer' })] });
    const r = await svc.run('2026-12-23');
    expect(r).toMatchObject({ day: '2026-12-23', candidates: 3, moved: 1, blocked: { no_method: 1, no_rate: 1, nothing_paid: 0 }, dryRun: false });
    const ins = calls.find((c) => /^INSERT IGNORE/.test(c.sql))!;
    expect((ins.values[0] as unknown[][])[0]).toEqual([1, 5, '2026-12-23', 'card', 143, 1, 1000000, 14300, 0, 985700]);
    expect(events).toEqual(['BEGIN', 'COMMIT', 'RELEASE']);
    expect(calls.some((c) => /RELEASE_LOCK/.test(c.sql))).toBe(true);
  });
  it('only reads completed, not yet moved, non-test hospital payments up to the day (parameterised)', async () => {
    const { svc, calls } = makeService();
    await svc.run('2026-12-23');
    const q = calls.find((c) => /FROM gangnamunni_platform_payments/.test(c.sql))!;
    expect(q.sql).toMatch(/b\.status = 'completed'/);
    expect(q.sql).toMatch(/m\.payment_id IS NULL/);
    expect(q.sql).toMatch(/b\.booking_date <= \?/);
    expect(q.values).toEqual(['mock_booking_payment', 'inicis_test', '2026-12-23', 5001]);
  });
  it('a dry run plans but writes nothing', async () => {
    const { svc, calls, events } = makeService({ candidates: [row(1)] });
    const r = await svc.run('2026-12-23', { dryRun: true });
    expect(r).toMatchObject({ candidates: 1, moved: 0, dryRun: true });
    expect(calls.some((c) => /INSERT/.test(c.sql))).toBe(false);
    expect(events).toEqual(['RELEASE']);
  });
  it('does nothing when another pass holds the lock', async () => {
    const { svc, calls } = makeService({ lock: 0, candidates: [row(1)] });
    expect(await svc.run('2026-12-23')).toMatchObject({ skipped: 'locked', moved: 0 });
    expect(calls.some((c) => /FROM gangnamunni_platform_payments/.test(c.sql))).toBe(false);
  });
  it('drops the connection when the lock cannot be released', async () => {
    const { svc, events } = makeService({ releaseFails: true });
    await svc.run('2026-12-23');
    expect(events).toEqual(['DESTROY']);
  });
});
