import { buildPending, parsePendingQuery, pendingQuery, statusOf, toPendingRow } from './settlement.pending.logic';

const row = (id: number, name: string, net: number, transferred: number, extra: Record<string, unknown> = {}) => toPendingRow({ hospital_id: id, hospital_name: name, paid: net + 1000, fee: 1000, net, transferred, last_on: '2026-11-20', payments: 2, unconfirmed: 0, ...extra });
const ROWS = [row(1, 'Aura', 22004040, 40000000 - 39000000), row(2, 'Raon', 30731260, 0), row(3, 'Shinsa', 5000000, 5000000, { last_on: '2026-11-02' }), row(4, 'Mari', 8324650, 3324650, { last_on: '2026-12-01' })];

describe('settlement B: query parsing', () => {
  it('defaults: whole history, hospitals with a balance, largest unsettled first', () => {
    expect(parsePendingQuery({})).toEqual({ hospitalId: 0, from: '', to: '', filter: 'balance', sort: 'unsettled', dir: 'desc' });
  });
  it('takes a range only as a pair, in order, shorter than a year', () => {
    expect(parsePendingQuery({ from: '2026-11-01', to: '2026-11-30' })).toMatchObject({ from: '2026-11-01', to: '2026-11-30' });
    expect(parsePendingQuery({ from: '2026-11-01' })).toEqual({ error: 'invalid', field: 'to' });
    expect(parsePendingQuery({ to: '2026-11-01' })).toEqual({ error: 'invalid', field: 'from' });
    expect(parsePendingQuery({ from: '2026-11-30', to: '2026-11-01' })).toEqual({ error: 'invalid', field: 'to' });
    expect(parsePendingQuery({ from: '2025-01-01', to: '2026-11-01' })).toEqual({ error: 'range_too_long', field: 'to' });
    expect(parsePendingQuery({ from: '2026-02-30', to: '2026-03-01' })).toEqual({ error: 'invalid', field: 'from' });
  });
  it('whitelists the filter, sort, direction and hospital', () => {
    expect(parsePendingQuery({ filter: 'all', sort: 'name', dir: 'asc', hospital_id: '7' })).toMatchObject({ filter: 'all', sort: 'name', dir: 'asc', hospitalId: 7 });
    for (const q of [{ filter: 'x' }, { sort: 'amount; DROP TABLE' }, { dir: 'up' }, { hospital_id: '0' }, { hospital_id: 'a' }]) expect(parsePendingQuery(q)).toHaveProperty('error');
  });
});

describe('settlement B: query', () => {
  it('is parameterised, cut to the scope in both halves, and ranges both the moves and the transfers', () => {
    const f = parsePendingQuery({ from: '2026-11-01', to: '2026-11-30', hospital_id: '12' }) as Parameters<typeof pendingQuery>[1];
    const q = pendingQuery({ scope: 'own', hospitalIds: [12] }, f);
    expect(q.sql).toMatch(/moved_on BETWEEN \? AND \?/);
    expect(q.sql).toMatch(/transferred_on BETWEEN \? AND \?/);
    expect(q.sql).toMatch(/CAST\(amount AS SIGNED\)/);
    expect(q.sql).not.toMatch(/SELECT \*/);
    expect(q.values).toEqual([12, 12, '2026-11-01', '2026-11-30', 12, 12, '2026-11-01', '2026-11-30', 501]);
  });
  it('without a range there is no date condition; a super admin has no scope condition', () => {
    const q = pendingQuery({ scope: 'all', hospitalIds: [] }, parsePendingQuery({}) as Parameters<typeof pendingQuery>[1]);
    expect(q.sql).not.toMatch(/BETWEEN/);
    expect(q.values).toEqual([501]);
  });
  it('a hospital account with no hospital reads nothing', () => {
    const q = pendingQuery({ scope: 'own', hospitalIds: [] }, parsePendingQuery({}) as Parameters<typeof pendingQuery>[1]);
    expect(q.sql).toMatch(/1 = 0/);
  });
});

describe('settlement B: figures', () => {
  it('status: nothing transferred / part transferred / nothing left', () => {
    expect(statusOf(100, 0)).toBe('unsettled');
    expect(statusOf(100, 40)).toBe('partly_settled');
    expect(statusOf(100, 100)).toBe('fully_settled');
    expect(statusOf(100, 120)).toBe('fully_settled');
  });
  it('totals cover every hospital; the filter only shrinks the list; unsettled = net - transferred', () => {
    const all = buildPending(ROWS, { hospitalId: 0, from: '', to: '', filter: 'all', sort: 'unsettled', dir: 'desc' });
    const bal = buildPending(ROWS, { hospitalId: 0, from: '', to: '', filter: 'balance', sort: 'unsettled', dir: 'desc' });
    expect(bal.totals).toEqual(all.totals);
    expect(all.totals.net - all.totals.transferred).toBe(all.totals.unsettled);
    expect(all.counts).toEqual({ withBalance: 3, all: 4 });
    expect(bal.hospitals.map((h) => h.hospitalName)).toEqual(['Raon', 'Aura', 'Mari']);   // Shinsa has nothing left
    expect(all.hospitals).toHaveLength(4);
  });
  it('sorts by unsettled, name or last counted day, both ways', () => {
    const f = { hospitalId: 0, from: '', to: '', filter: 'all' as const };
    expect(buildPending(ROWS, { ...f, sort: 'unsettled', dir: 'asc' }).hospitals[0].hospitalName).toBe('Shinsa');
    expect(buildPending(ROWS, { ...f, sort: 'name', dir: 'asc' }).hospitals.map((h) => h.hospitalName)).toEqual(['Aura', 'Mari', 'Raon', 'Shinsa']);
    expect(buildPending(ROWS, { ...f, sort: 'name', dir: 'desc' }).hospitals[0].hospitalName).toBe('Shinsa');
    expect(buildPending(ROWS, { ...f, sort: 'last_counted', dir: 'desc' }).hospitals[0].hospitalName).toBe('Mari');
  });
  it('a hospital that only has transfers in the range shows a negative unsettled (more went out than was counted in it)', () => {
    const r = toPendingRow({ hospital_id: 9, hospital_name: 'X', paid: 0, fee: 0, net: 0, transferred: 700, last_on: null, payments: 0, unconfirmed: 0 });
    expect(r).toMatchObject({ unsettled: -700, status: 'fully_settled', lastCountedOn: null });
  });
});
