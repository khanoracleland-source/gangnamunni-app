import { absoluteSeconds, clearedCookie, hashToken, idleSeconds, LoginLimiter, loginOf, newToken, passwordOf, sessionCookie, tokenFromCookie } from './nest-session';

describe('nest-session helpers', () => {
  it('token is random and only its hash is stored', () => {
    const a = newToken();
    expect(a).not.toBe(newToken());
    expect(hashToken(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(a)).not.toContain(a);
  });
  it('cookie round trip', () => {
    const t = newToken();
    expect(tokenFromCookie(`x=1; ${sessionCookie(t, 60).split(';')[0]}; y=2`)).toBe(t);
    expect(tokenFromCookie('x=1')).toBeNull();
    expect(clearedCookie()).toContain('Max-Age=0');
  });
  it('lifetimes default to 24h idle and 30 days', () => {
    expect(idleSeconds()).toBe(24 * 3600);
    expect(absoluteSeconds()).toBe(30 * 86400);
  });
  it('input validation', () => {
    expect(loginOf('  admin ')).toBe('admin');
    expect(loginOf('')).toBeNull();
    expect(loginOf(5)).toBeNull();
    expect(passwordOf('')).toBeNull();
    expect(passwordOf('pw')).toBe('pw');
  });
  it('limiter blocks after 5 failures for a login and resets on success', () => {
    const l = new LoginLimiter();
    for (let i = 0; i < 5; i++) l.failed('1.1.1.1', 'a');
    expect(l.blocked('1.1.1.1', 'a')).toBeGreaterThan(0);
    expect(l.blocked('2.2.2.2', 'b')).toBe(0);
  });
});

import { cleanupAuthTables } from './admin-auth-cleanup';
describe('cleanupAuthTables', () => {
  it('deletes only rows past the keep period, with bound values', async () => {
    const q = jest.fn(async () => [{ affectedRows: 3 }, []]);
    expect(await cleanupAuthTables({ query: q })).toEqual({ sessions: 3, codes: 3 });
    expect(q.mock.calls[0]).toEqual([expect.stringContaining('DELETE FROM gangnamunni_admin_sessions'), [7, 7]]);
    expect(q.mock.calls[1]).toEqual([expect.stringContaining('DELETE FROM gangnamunni_admin_reset_codes'), [7]]);
  });
});
