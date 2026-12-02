import { SignupFunnelRetentionService } from './signup-funnel.retention.service';

describe('signup funnel retention (part 3)', () => {
  const calls: { sql: string; values: unknown[] }[] = [];
  let on = true;
  let batches: number[] = [];
  const rw = { get: () => (on ? { query: jest.fn(async (sql: string, values: unknown[] = []) => { calls.push({ sql, values }); return sql.startsWith('SELECT') ? [[{ n: 7 }]] : [{ affectedRows: batches.shift() ?? 0 }]; }) } : null) };
  const svc = new SignupFunnelRetentionService(rw as any);
  beforeEach(() => { calls.length = 0; on = true; batches = [3]; });

  it('dry run only counts', async () => {
    expect(await svc.cleanup(90, true)).toEqual({ rows: 7 });
    expect(calls).toHaveLength(1);
    expect(calls[0].sql).toMatch(/^SELECT COUNT/);
    expect(calls[0].values).toEqual([90]);
  });
  it('real run deletes with a parameter and keeps at least 7 days', async () => {
    expect(await svc.cleanup(1, false)).toEqual({ rows: 3 });
    expect(calls[0].sql).toBe('DELETE FROM gangnamunni_signup_funnel WHERE created_at < DATE_SUB(NOW(), INTERVAL ? DAY) LIMIT 5000');
    expect(calls[0].values).toEqual([7]);
  });
  it('deletes in batches until a short batch', async () => {
    batches = [5000, 5000, 12];
    expect(await svc.cleanup(90, false)).toEqual({ rows: 10012 });
    expect(calls).toHaveLength(3);
  });
  it('no write user configured -> error, nothing run', async () => {
    on = false;
    await expect(svc.cleanup(90, false)).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });
});
