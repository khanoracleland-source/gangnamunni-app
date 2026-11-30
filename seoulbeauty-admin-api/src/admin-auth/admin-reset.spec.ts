import { AdminResetService } from './admin-reset.service';
import { codeHash, codeOf, newCode, RateWindow, resetMail, sameHash, ticketHash, ticketOf } from './admin-reset.logic';

describe('reset logic', () => {
  it('codes are six digits and only digits are accepted', () => {
    expect(newCode()).toMatch(/^\d{6}$/);
    expect(codeOf(' 123 456 ')).toBe('123456');
    expect(codeOf('12345')).toBeNull();
    expect(codeOf('12345a')).toBeNull();
    expect(codeOf(123456)).toBeNull();
  });
  it('hash depends on the account and compares safely', () => {
    expect(sameHash(codeHash(1, '123456'), codeHash(1, '123456'))).toBe(true);
    expect(sameHash(codeHash(1, '123456'), codeHash(2, '123456'))).toBe(false);
    expect(sameHash(codeHash(1, '123456'), '')).toBe(false);
    expect(ticketOf(ticketHash('x'))).toBe(ticketHash('x'));
    expect(ticketOf('zz')).toBeNull();
  });
  it('mail has the code and escapes the name', () => {
    const m = resetMail('<b>x</b>', '012345');
    expect(m.html).toContain('012345');
    expect(m.html).not.toContain('<b>x</b>');
  });
  it('rate window', () => {
    let t = 0;
    const w = new RateWindow(2, 1000, () => t);
    expect(w.hit('a')).toBe(true); expect(w.hit('a')).toBe(true); expect(w.hit('a')).toBe(false);
    t = 1500; expect(w.hit('a')).toBe(true);
  });
});

type Call = { sql: string; values: unknown[] };
function setup(opts: { account?: Record<string, unknown> | null; codeRow?: Record<string, unknown> | null; recent?: boolean; ticketRow?: Record<string, unknown> | null } = {}) {
  process.env.SMTP_PASSWORD = 'x';
  const calls: Call[] = [];
  const conn = {
    calls: [] as Call[],
    query: jest.fn(async (sql: string, values: unknown[]) => {
      conn.calls.push({ sql, values });
      if (sql.startsWith('SELECT id, admin_id')) return [opts.ticketRow ? [opts.ticketRow] : [], []];
      return [{ affectedRows: 1 }, []];
    }),
    beginTransaction: jest.fn(async () => undefined), commit: jest.fn(async () => undefined), rollback: jest.fn(async () => undefined), release: jest.fn(),
  };
  const pool = {
    query: jest.fn(async (sql: string, values: unknown[]) => {
      calls.push({ sql, values });
      if (sql.includes('created_at >')) return [opts.recent ? [{ id: 9 }] : [], []];
      if (sql.startsWith('SELECT id, code_hash')) return [opts.codeRow ? [opts.codeRow] : [], []];
      if (sql.startsWith('INSERT')) return [{ insertId: 5, affectedRows: 1 }, []];
      return [{ affectedRows: 1 }, []];
    }),
    getConnection: jest.fn(async () => conn),
  };
  const accounts = { find: jest.fn(async () => (opts.account === undefined ? { id: 7, name: 'A', email: 'a@seoulbeauty.app', role: 'super_admin' } : opts.account)) };
  const mail = { send: jest.fn(async () => true) };
  const svc = new AdminResetService(accounts as never, mail as never, { get: () => pool } as never);
  return { svc, calls, conn, mail, pool };
}

describe('AdminResetService', () => {
  it('request: mails a code for a known account and stores only its hash', async () => {
    const { svc, calls, mail } = setup();
    await svc.request('admin', '1.1.1.1');
    expect(mail.send).toHaveBeenCalledTimes(1);
    const code = /(\d{6})<\/p>/.exec((mail.send.mock.calls[0] as unknown[])[2] as string)?.[1] as string;
    const ins = calls.find((c) => c.sql.startsWith('INSERT'))!;
    expect(ins.values[1]).toBe(codeHash(7, code));
    expect(JSON.stringify(calls)).not.toContain(`"${code}"`);
  });
  it('request: unknown account, no e-mail, other role or cooldown send nothing and answer alike', async () => {
    for (const o of [{ account: null }, { account: { id: 7, email: '', role: 'super_admin' } }, { account: { id: 7, email: 'a@seoulbeauty.app', role: 'viewer' } }, { recent: true }]) {
      const { svc, mail } = setup(o);
      await expect(svc.request('admin', '1.1.1.1')).resolves.toBeUndefined();
      expect(mail.send).not.toHaveBeenCalled();
    }
  });
  it('request: 503 when SMTP is not configured, 429 after too many', async () => {
    const { svc } = setup();
    for (let i = 0; i < 3; i++) await svc.request('same', `9.9.9.${i}`);
    await expect(svc.request('same', '8.8.8.8')).rejects.toMatchObject({ status: 429 });
    delete process.env.SMTP_PASSWORD;
    await expect(svc.request('other', '8.8.8.8')).rejects.toMatchObject({ status: 503 });
  });
  it('verify: right code gives a ticket, wrong code and unknown account give invalid_code', async () => {
    const good = setup({ codeRow: { id: 3, code_hash: codeHash(7, '123456') } });
    const ticket = await good.svc.verify('admin', '123456', '1.1.1.1');
    expect(ticket).toMatch(/^[0-9a-f]{64}$/);
    expect(good.calls.some((c) => c.sql.includes('SET attempts = attempts + 1'))).toBe(true);
    const bad = setup({ codeRow: { id: 3, code_hash: codeHash(7, '123456') } });
    await expect(bad.svc.verify('admin', '000000', '1.1.1.1')).rejects.toMatchObject({ response: { error: 'invalid_code' } });
    const none = setup({ account: null });
    await expect(none.svc.verify('admin', '123456', '1.1.1.1')).rejects.toMatchObject({ response: { error: 'invalid_code' } });
  });
  it('confirm: sets the password, raises cred_epoch and ends sessions in one transaction', async () => {
    const { svc, conn } = setup({ ticketRow: { id: 3, admin_id: 7 } });
    await svc.confirm('a'.repeat(64), 'new-password-1', '1.1.1.1');
    const sqls = conn.calls.map((c) => c.sql).join('\n');
    expect(sqls).toContain('SET password = ?, cred_epoch = cred_epoch + 1');
    expect(sqls).toContain('UPDATE gangnamunni_admin_sessions SET revoked_at');
    expect(conn.commit).toHaveBeenCalled();
    const upd = conn.calls.find((c) => c.sql.includes('SET password'))!;
    expect(String(upd.values[0])).toMatch(/^\$2y\$10\$/);
  });
  it('confirm: unknown ticket rolls back; short or too long password is refused before the database', async () => {
    const { svc, conn, pool } = setup({ ticketRow: null });
    await expect(svc.confirm('a'.repeat(64), 'new-password-1', '1.1.1.1')).rejects.toMatchObject({ response: { error: 'invalid_ticket' } });
    expect(conn.rollback).toHaveBeenCalled();
    await expect(svc.confirm('a'.repeat(64), 'short', '1.1.1.2')).rejects.toMatchObject({ response: { error: 'invalid_password' } });
    await expect(svc.confirm('a'.repeat(64), 'x'.repeat(73), '1.1.1.3')).rejects.toMatchObject({ response: { error: 'invalid_password' } });
    expect(pool.getConnection).toHaveBeenCalledTimes(1);
  });
});
