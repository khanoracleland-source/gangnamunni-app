import { parseAdminSession } from './admin-session.service';

describe('parseAdminSession', () => {
  it('signed out', () => {
    expect(parseAdminSession({ loggedIn: false, admin: null })).toEqual({ loggedIn: false, admin: null });
  });
  it('signed in: platform account has no hospital', () => {
    expect(parseAdminSession({ loggedIn: true, admin: { id: '3', username: 'root', name: '최고', role: 'super_admin', hospitalId: null } }))
      .toEqual({ loggedIn: true, admin: { id: 3, username: 'root', name: '최고', role: 'super_admin', hospitalId: null } });
  });
  it('signed in: hospital account keeps its hospital', () => {
    expect(parseAdminSession({ loggedIn: true, admin: { id: 9, username: 'h', name: 'h', role: 'hospital_admin', hospitalId: 12 } })?.admin?.hospitalId).toBe(12);
  });
  it.each([
    null, 'ok', [], {}, { loggedIn: 'yes' }, { loggedIn: true }, { loggedIn: true, admin: null },
    { loggedIn: true, admin: { id: 0, role: 'super_admin' } }, { loggedIn: true, admin: { id: 5 } }, { loggedIn: true, admin: { id: 5, role: 7 } },
    { error: 'session_unavailable' },
  ])('anything else is rejected: %j', (body) => {
    expect(parseAdminSession(body)).toBeNull();
  });
});

describe('AdminSessionService with the panel sessions on', () => {
  const { AdminSessionService } = jest.requireActual('./admin-session.service') as typeof import('./admin-session.service');
  afterEach(() => { delete process.env.ADMIN_NEST_SESSIONS; jest.restoreAllMocks(); });

  it('never asks PHP: a known token signs in, an unknown one is anonymous', async () => {
    process.env.ADMIN_NEST_SESSIONS = '1';
    const admin = { id: 1, username: 'a', name: 'A', role: 'super_admin', hospitalId: null };
    const { newToken } = jest.requireActual('./nest-session') as typeof import('./nest-session');
    const good = newToken();
    const store = { lookup: jest.fn(async (t: string) => (t === good ? admin : null)) };
    const fetchSpy = jest.spyOn(globalThis, 'fetch');
    const svc = new AdminSessionService(store as never);
    expect(await svc.fromCookie(`sb_admin_sid=${good}`)).toEqual({ loggedIn: true, admin });
    expect(await svc.fromCookie(`sb_admin_sid=${newToken()}; PHPSESSID=abc`)).toEqual({ loggedIn: false, admin: null });
    expect(await svc.fromCookie('PHPSESSID=abc')).toEqual({ loggedIn: false, admin: null });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
