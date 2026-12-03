import { buildTransferred, entriesQuery, parseEntriesQuery, parseTransferredQuery, toEntry, toTransferredRow, transferredAllTimeQuery, transferredQuery } from './settlement.transferred.logic';

const SUPER = { scope: 'all' as const, hospitalIds: [] };
const OWN = { scope: 'own' as const, hospitalIds: [12] };

describe('settlement C: parsing', () => {
  it('defaults: whole history, latest transfer first', () => {
    expect(parseTransferredQuery({})).toEqual({ hospitalId: 0, from: '', to: '', sort: 'last', dir: 'desc' });
  });
  it('range only as a pair, in order, under a year', () => {
    expect(parseTransferredQuery({ from: '2026-11-01', to: '2026-11-30' })).toMatchObject({ from: '2026-11-01', to: '2026-11-30' });
    expect(parseTransferredQuery({ from: '2026-11-01' })).toEqual({ error: 'invalid', field: 'to' });
    expect(parseTransferredQuery({ from: '2026-11-30', to: '2026-11-01' })).toEqual({ error: 'invalid', field: 'to' });
    expect(parseTransferredQuery({ from: '2025-01-01', to: '2026-11-01' })).toEqual({ error: 'range_too_long', field: 'to' });
  });
  it('whitelists sort and direction', () => {
    for (const q of [{ sort: 'x' }, { dir: 'up' }, { hospital_id: '0' }]) expect(parseTransferredQuery(q)).toHaveProperty('error');
    expect(parseEntriesQuery({ page: '2', hospital_id: '4' })).toMatchObject({ page: 2, hospitalId: 4 });
    expect(parseEntriesQuery({ page: '0' })).toHaveProperty('error');
  });
});

describe('settlement C: queries', () => {
  it('nets reversals off, lists only hospitals with something transferred, is scoped and parameterised', () => {
    const f = parseTransferredQuery({ from: '2026-11-01', to: '2026-11-30' }) as Parameters<typeof transferredQuery>[1];
    const q = transferredQuery(OWN, f);
    expect(q.sql).toMatch(/HAVING total > 0/);
    expect(q.sql).toMatch(/transferred_on BETWEEN \? AND \?/);
    expect(q.sql).toMatch(/CAST\(x\.amount AS SIGNED\)/);
    expect(q.values).toEqual([12, '2026-11-01', '2026-11-30', 501]);
    expect(transferredQuery(SUPER, parseTransferredQuery({}) as Parameters<typeof transferredQuery>[1]).sql).not.toMatch(/BETWEEN/);
  });
  it('all-time query has no date condition', () => {
    expect(transferredAllTimeQuery(SUPER).sql).not.toMatch(/BETWEEN/);
  });
  it('ledger is newest first and pages with one extra row', () => {
    const q = entriesQuery(OWN, parseEntriesQuery({ page: '2' }) as Parameters<typeof entriesQuery>[1]);
    expect(q.sql).toMatch(/ORDER BY x\.transferred_on DESC, x\.id DESC/);
    expect(q.values.slice(-2)).toEqual([21, 20]);
  });
});

describe('settlement C: figures', () => {
  const rows = [
    toTransferredRow({ hospital_id: 1, hospital_name: 'Aura', total: '300', cnt: '2', last_on: '2026-11-20' }),
    toTransferredRow({ hospital_id: 2, hospital_name: 'Raon', total: '900', cnt: '1', last_on: '2026-11-02' }),
  ];
  it('total sums the hospitals; sorting by total and name', () => {
    expect(buildTransferred(rows, { sort: 'total', dir: 'desc' })).toMatchObject({ total: 1200, hospitalsCount: 2 });
    expect(buildTransferred(rows, { sort: 'total', dir: 'desc' }).hospitals.map((h) => h.hospitalName)).toEqual(['Raon', 'Aura']);
    expect(buildTransferred(rows, { sort: 'last', dir: 'desc' }).hospitals.map((h) => h.hospitalName)).toEqual(['Aura', 'Raon']);
    expect(buildTransferred(rows, { sort: 'name', dir: 'asc' }).hospitals.map((h) => h.hospitalName)).toEqual(['Aura', 'Raon']);
  });
  it('ledger row: reversible only while it is an un-reversed transfer; authors only for super admins', () => {
    const r = { id: 5, hospital_id: 1, hospital_name: 'Aura', kind: 'transfer', amount: '100', transferred_on: '2026-11-20', memo: 'm', reversal_of: null, created_by_name: 'Boss', created_at: '2026-11-20 10:00:00', reversed: 0 };
    expect(toEntry(r, true)).toMatchObject({ reversible: true, createdByName: 'Boss' });
    expect(toEntry(r, false).createdByName).toBe('');
    expect(toEntry({ ...r, reversed: 1 }, true).reversible).toBe(false);
    expect(toEntry({ ...r, kind: 'reversal', reversal_of: 4 }, true)).toMatchObject({ reversible: false, reversalOf: 4 });
  });
});
