import { buildMemberPick, memberPickQuery, grantCountQuery, buildSettings, expiryOf, grantListQuery, MAX_GRANT_AMOUNT, pagingOf, planGrant, planSettings, planV2, buildTop, buildLedger} from './points.logic';

const basic = { enabled: true, signup_enabled: true, review_enabled: false, booking_enabled: true, signup_point: 1000, review_default_point: 500, booking_percent: 1.5, expire_days: 0 };
const v2 = {
  v2_policy_enabled: true, v2_expire_job_enabled: true, v2_point_use_enabled: true, v2_progress_enabled: false, v2_first_review_enabled: false,
  v2_expire_days: 90, v2_holidays: '2026-12-25, 2026-01-01',
};

describe('points logic: basic settings', () => {
  it('accepts a complete body and turns it into stored strings', () => {
    const r = planSettings(basic);
    expect(r).toEqual({ ok: true, pairs: { enabled: '1', signup_enabled: '1', review_enabled: '0', booking_enabled: '1', signup_point: '1000', review_default_point: '500', expire_days: '0', booking_percent: '1.5' } });
  });
  it('refuses unknown, missing, negative, fractional and non-boolean values', () => {
    const r = planSettings({ ...basic, extra: 1, signup_point: -1, review_default_point: 1.5, enabled: 'yes', booking_percent: 101 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors).toEqual({ extra: 'not_allowed', signup_point: 'bad_format', review_default_point: 'bad_format', enabled: 'bad_format', booking_percent: 'bad_format' });
    const { expire_days, ...rest } = basic;
    void expire_days;
    expect(planSettings(rest)).toEqual({ ok: false, errors: { expire_days: 'required' } });
    expect(planSettings([])).toEqual({ ok: false, errors: { body: 'bad_format' } });
    expect(planSettings(JSON.parse('{"__proto__":1}')).ok).toBe(false);
  });
});

describe('points logic: v2 settings', () => {
  const sw = { v2_policy_enabled: true, v2_expire_job_enabled: true, v2_point_use_enabled: true, v2_progress_enabled: false, v2_first_review_enabled: false };
  it('keeps the expire job and the point use off while the lots are not rebuilt', () => {
    const r = planV2(v2, false);
    expect(r.ok && r.pairs).toMatchObject({ v2_expire_job_enabled: '0', v2_point_use_enabled: '0', v2_policy_enabled: '1', v2_expire_days: '90', v2_holidays: '2026-01-01,2026-12-25' });
    const on = planV2(v2, true);
    expect(on.ok && on.pairs).toMatchObject({ v2_expire_job_enabled: '1', v2_point_use_enabled: '1' });
  });
  it('saves only the numbers that were sent and refuses bad dates and unknown keys', () => {
    expect(planV2({ ...sw, v2_monthly_cap: 5 }, true)).toEqual({ ok: true, pairs: expect.objectContaining({ v2_monthly_cap: '5', v2_holidays: '' }) });
    expect(planV2({ ...sw, v2_holidays: '2026-02-30' }, true)).toEqual({ ok: false, errors: { v2_holidays: 'bad_format' } });
    expect(planV2({ ...sw, v2_holidays: 'x' }, true).ok).toBe(false);
    expect(planV2({ ...sw, hack: 1, v2_monthly_cap: -3 }, true)).toEqual({ ok: false, errors: { hack: 'not_allowed', v2_monthly_cap: 'bad_format' } });
    expect(planV2({ v2_policy_enabled: true }, true).ok).toBe(false);
    const nine = Array.from({ length: 9 }, (_, i) => `2026-12-${String(i + 10).padStart(2, '0')}`).join(','); // 99 characters: the column holds 100
    expect(planV2({ ...sw, v2_holidays: nine }, true)).toEqual({ ok: true, pairs: expect.objectContaining({ v2_holidays: nine }) });
    expect(planV2({ ...sw, v2_holidays: `${nine},2026-12-25` }, true)).toEqual({ ok: false, errors: { v2_holidays: 'bad_format' } });
  });
  it('builds the answer with defaults for rows that do not exist', () => {
    const out = buildSettings([{ skey: 'schema_version', sval: '3' }, { skey: 'enabled', sval: '1' }]);
    expect(out).toMatchObject({ schemaVersion: 3, v2Schema: false, lotsReady: false });
    expect(out.basic).toMatchObject({ enabled: true, signup_enabled: true, booking_enabled: false, signup_point: 0 });
    expect(out.v2).toMatchObject({ v2_expire_days: 90, v2_holidays: '' });
  });
});

describe('points logic: manual grant', () => {
  const ok = { member: ' kim01 ', direction: 'add', amount: 3000, reason: ' 이벤트 보상 ' };
  it('accepts a grant and trims the member and the reason', () => {
    expect(planGrant(ok)).toEqual({ ok: true, plan: { member: 'kim01', direction: 'add', amount: 3000, reason: '이벤트 보상' } });
    expect(planGrant({ ...ok, member: 15, direction: 'sub', amount: '500' })).toEqual({ ok: true, plan: { member: '15', direction: 'sub', amount: 500, reason: '이벤트 보상' } });
  });
  it('requires a reason: missing, empty, blank, one character, too long and control characters are all refused', () => {
    const { reason, ...none } = ok;
    void reason;
    expect(planGrant(none)).toEqual({ ok: false, errors: { reason: 'required' } });
    for (const r of ['', '   ', null, 5]) expect(planGrant({ ...ok, reason: r })).toMatchObject({ ok: false, errors: expect.objectContaining({ reason: expect.any(String) }) });
    expect(planGrant({ ...ok, reason: 'a' })).toEqual({ ok: false, errors: { reason: 'bad_format' } });
    expect(planGrant({ ...ok, reason: 'a'.repeat(201) })).toEqual({ ok: false, errors: { reason: 'bad_format' } });
    expect(planGrant({ ...ok, reason: 'a'.repeat(200) }).ok).toBe(true);
    expect(planGrant({ ...ok, reason: 'x\ny' })).toEqual({ ok: false, errors: { reason: 'bad_format' } });
  });
  it('refuses a bad direction, amount and member and any other field', () => {
    expect(planGrant({ ...ok, direction: 'earn' })).toEqual({ ok: false, errors: { direction: 'bad_format' } });
    for (const a of [0, -5, 1.5, MAX_GRANT_AMOUNT + 1, 'abc', null]) expect(planGrant({ ...ok, amount: a }).ok).toBe(false);
    expect(planGrant({ ...ok, member: '' }).ok).toBe(false);
    expect(planGrant({ ...ok, member: 'a'.repeat(31) }).ok).toBe(false);
    expect(planGrant({ ...ok, type: 'x' })).toEqual({ ok: false, errors: { type: 'not_allowed' } });
    expect(planGrant([]).ok).toBe(false);
  });
});

describe('points logic: helpers', () => {
  it('computes the expiry in Korea time and never for zero days', () => {
    expect(expiryOf(0)).toBeNull();
    expect(expiryOf(-1)).toBeNull();
    expect(expiryOf(90, new Date('2026-11-30T20:00:00Z'))).toBe('2027-03-01');
  });
  it('pages from 1 and filters the journal by member with parameters', () => {
    expect(pagingOf({ page: '3' })).toEqual({ page: 3, perPage: 20 });
    expect(pagingOf({ page: '-1' }).page).toBe(1);
    const q = grantListQuery('15', { page: 2, perPage: 20 });
    expect(q.sql).toContain('(a.member_no = ? OR a.member_id = ? OR m.mb_nick LIKE ? OR m.mb_email LIKE ?)');
    expect(q.values).toEqual([15, '15', '%15%', '%15%', 20, 20]);
    const byId = grantListQuery("kim01' OR 1=1", { page: 1, perPage: 20 });
    expect(byId.sql).not.toContain('kim01');
    expect(byId.values[0]).toBe("kim01' OR 1=1");
  });
  it('searches the nickname and the e-mail by a part of them and escapes the wildcards', () => {
    const q = grantListQuery('50%_a@b', { page: 1, perPage: 20 });
    expect(q.sql).toContain('m.mb_nick LIKE ?');
    expect(q.sql).toContain('LEFT JOIN g5_member m');
    expect(q.values.slice(0, 3)).toEqual(['50%_a@b', '%50\\%\\_a@b%', '%50\\%\\_a@b%']);
    expect(grantCountQuery('민지').sql).toContain('LEFT JOIN g5_member m');
  });
});

describe('points logic: member names', () => {
  it('carries the nickname and e-mail of the member into the ledger and the ranking', () => {
    const row = { id: 1, member_id: 5, mb_id: 'kim01', mb_nick: '민지', mb_email: 'a@b.kr', type: 'earn', amount: 10, balance: 10, reason: 'x', created_at: '2026-11-30 10:00:00' };
    expect(buildLedger({ page: 1, perPage: 20 }, 1, [row]).items[0]).toMatchObject({ memberId: 'kim01', nick: '민지', email: 'a@b.kr' });
    expect(buildTop([{ member_id: 5, mb_id: 'kim01', mb_nick: '민지', mb_email: 'a@b.kr', balance: 10, tx_count: 1 }])[0]).toMatchObject({ nick: '민지', email: 'a@b.kr' });
  });
});

describe('points logic: member picker', () => {
  it('finds by login id, number, nickname or e-mail with parameters only, and skips members who left', () => {
    const q = memberPickQuery("kim' OR 1=1");
    expect(q.sql).not.toContain('kim');
    expect(q.sql).toContain("mb_leave_date IS NULL OR mb_leave_date = ''");
    expect(q.sql).toContain('mb_nick LIKE ?');
    expect(q.sql).toContain('mb_email LIKE ?');
    expect(q.values[0]).toBe("kim' OR 1=1");
    expect(q.values[q.values.length - 1]).toBe(8);
    const n = memberPickQuery('277');
    expect(n.sql).toContain('mb_no = ?');
    expect(n.values.slice(0, 2)).toEqual(['277', 277]);
  });
  it('maps the rows', () => {
    expect(buildMemberPick([{ mb_no: 5, mb_id: 'kim01', mb_nick: '민지', mb_email: 'a@b.kr' }])).toEqual([{ memberNo: 5, memberId: 'kim01', nick: '민지', email: 'a@b.kr' }]);
  });
});
