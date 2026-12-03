import { exceedsUnsettled, parseReverseBody, parseTransferBody, transferLockKey, unsettledOf } from './settlement.transfers.logic';

const RID = 'a'.repeat(64);
const TODAY = '2026-12-03';
const good = { hospitalId: 12, amount: 10000000, transferredOn: '2026-12-02', memo: 'Inicis batch 1', requestId: RID };

describe('settlement transfers: body checks', () => {
  it('accepts a valid transfer and cleans the memo', () => {
    expect(parseTransferBody({ ...good, memo: '  Inicis\n batch  1 ' }, TODAY)).toEqual({ ok: true, body: { ...good, memo: 'Inicis batch 1' } });
    expect(parseTransferBody({ hospitalId: '12', amount: '500', transferredOn: TODAY, requestId: RID }, TODAY)).toEqual({ ok: true, body: { hospitalId: 12, amount: 500, transferredOn: TODAY, memo: '', requestId: RID } });
  });
  it('refuses unknown fields, bad amounts, bad hospitals, bad request ids', () => {
    const bad = (o: object) => (parseTransferBody({ ...good, ...o }, TODAY) as { ok: false; errors: Record<string, string> }).errors;
    expect(bad({ extra: 1 })).toEqual({ extra: 'unknown_field' });
    for (const amount of [0, -5, 1.5, '1e3', 'ten', 10000000000, null]) expect(bad({ amount })).toEqual({ amount: 'invalid' });
    for (const hospitalId of [0, -1, 'x', 1.2]) expect(bad({ hospitalId })).toEqual({ hospitalId: 'invalid' });
    for (const requestId of ['', 'abc', 'A'.repeat(64), 5]) expect(bad({ requestId })).toEqual({ requestId: 'invalid' });
    expect(bad({ memo: 'x'.repeat(256) })).toEqual({ memo: 'too_long' });
    expect(bad({ memo: 5 })).toEqual({ memo: 'invalid' });
  });
  it('refuses a future date, a date far in the past, and a date that does not exist', () => {
    const bad = (transferredOn: unknown) => (parseTransferBody({ ...good, transferredOn }, TODAY) as { ok: false; errors: Record<string, string> }).errors;
    expect(bad('2026-12-04')).toEqual({ transferredOn: 'out_of_range' });
    expect(bad('2025-11-01')).toEqual({ transferredOn: 'out_of_range' });
    expect(bad('2026-02-30')).toEqual({ transferredOn: 'bad_format' });
    expect(bad(undefined)).toEqual({ transferredOn: 'bad_format' });
    expect(parseTransferBody({ ...good, transferredOn: '2025-12-03' }, TODAY).ok).toBe(true); // 365 days back
  });
  it('a non-object body is a format error', () => {
    for (const raw of [null, 'x', [], 5]) expect(parseTransferBody(raw, TODAY)).toEqual({ ok: false, errors: { body: 'bad_format' } });
    expect(parseReverseBody(null)).toEqual({ ok: false, errors: { body: 'bad_format' } });
  });
  it('a reversal needs a reason and a request id', () => {
    expect(parseReverseBody({ reason: ' Wrong amount ', requestId: RID })).toEqual({ ok: true, reason: 'Wrong amount', requestId: RID });
    expect(parseReverseBody({ requestId: RID })).toEqual({ ok: false, errors: { reason: 'required' } });
    expect(parseReverseBody({ reason: 'x'.repeat(201), requestId: RID })).toEqual({ ok: false, errors: { reason: 'too_long' } });
    expect(parseReverseBody({ reason: 'x', requestId: 'nope', amount: 5 })).toEqual({ ok: false, errors: { amount: 'unknown_field', requestId: 'invalid' } });
  });
});

describe('settlement transfers: balance rules', () => {
  it('unsettled is what is counted in B less what was transferred', () => {
    expect(unsettledOf(250482010, 129507090)).toBe(120974920);
  });
  it('a transfer may equal the balance but not exceed it, and nothing may be transferred when nothing is due', () => {
    expect(exceedsUnsettled(100, 100)).toBe(false);
    expect(exceedsUnsettled(101, 100)).toBe(true);
    expect(exceedsUnsettled(1, 0)).toBe(true);
    expect(exceedsUnsettled(1, -50)).toBe(true);
  });
  it('locks per hospital', () => { expect(transferLockKey(12)).toBe('settlement_transfer_12'); });
});
