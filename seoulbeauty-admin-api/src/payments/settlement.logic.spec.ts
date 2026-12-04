import { ALERT_DAYS, feeExpiryAlerts, parseFeeBody } from './payment-fees.logic';
import { isConfirmedOn, netOf, parseDayArg, planMoves, rateRowOn } from './settlement.logic';

const rates = [
  { payMethod: 'card' as const, rateBp: 143, effectiveFrom: '2026-08-14', validUntil: '2026-12-23' },
  { payMethod: 'card' as const, rateBp: 150, effectiveFrom: '2026-12-24', validUntil: null },
  { payMethod: 'bank_transfer' as const, rateBp: 100, effectiveFrom: '2026-08-14', validUntil: '2027-02-13' },
];
const cand = (o: Partial<{ paymentId: number; hospitalId: number; payMethod: string; amount: number; refunded: number; points: number }> = {}) => ({ paymentId: 1, hospitalId: 5, payMethod: 'card', amount: 1000000, refunded: 0, points: 0, ...o });

describe('settlement: the rate is fixed on the day the payment moves to B', () => {
  it('uses the rate in force on the move day (treatment on 12-23 keeps the old rate, 12-24 takes the new one)', () => {
    const a = planMoves([cand()], rates, '2026-12-23');
    expect(a.rows[0]).toMatchObject({ feeRateBp: 143, feeAmount: 14300, netAmount: 985700, rateConfirmed: true, movedOn: '2026-12-23' });
    const b = planMoves([cand()], rates, '2026-12-24');
    expect(b.rows[0]).toMatchObject({ feeRateBp: 150, feeAmount: 15000, netAmount: 985000 });
  });
  it('rounds the fee down and subtracts a part refund first', () => {
    const r = planMoves([cand({ amount: 33333, refunded: 3333 })], rates, '2026-12-01').rows[0];
    expect(r.paidAmount).toBe(30000);
    expect(r.feeAmount).toBe(Math.floor((30000 * 143) / 10000));
    expect(r.netAmount).toBe(30000 - r.feeAmount);
  });
  it('adds the points that covered part of the price to what the hospital is due', () => {
    expect(netOf(cand({ amount: 50000, points: 5000 }), 100)).toEqual({ paid: 50000, fee: 500, points: 5000, net: 54500 });
  });
  it('picks the method\'s own rate', () => {
    expect(planMoves([cand({ payMethod: 'bank_transfer' })], rates, '2026-12-23').rows[0]).toMatchObject({ payMethod: 'bank_transfer', feeRateBp: 100 });
  });
  it('blocks (never guesses) a payment with no recorded method, no rate yet, or nothing left paid', () => {
    const p = planMoves([cand({ paymentId: 1, payMethod: '' }), cand({ paymentId: 2 }), cand({ paymentId: 3, amount: 1000, refunded: 1000 })], rates, '2026-01-01');
    expect(p.rows).toEqual([]);
    expect(p.blocked).toEqual([{ paymentId: 1, reason: 'no_method' }, { paymentId: 2, reason: 'no_rate' }, { paymentId: 3, reason: 'nothing_paid' }]);
  });
  it('marks a move after the confirmed period as not confirmed (the last rate carries on)', () => {
    const r = planMoves([cand({ payMethod: 'bank_transfer' })], rates, '2027-03-01').rows[0];
    expect(r).toMatchObject({ feeRateBp: 100, rateConfirmed: false });
    expect(isConfirmedOn(rates[1], '2030-01-01')).toBe(true); // no end date
    expect(rateRowOn(rates, 'card', '2026-12-23')?.rateBp).toBe(143);
  });
});

describe('settlement: day argument', () => {
  it('accepts a real date only', () => {
    expect(parseDayArg([])).toBeNull();
    expect(parseDayArg(['--dry-run', '--day=2026-12-15'])).toBe('2026-12-15');
    for (const bad of ['--day=2026-02-30', '--day=15-12-2026', '--day=']) expect(parseDayArg([bad])).toBe('invalid');
  });
});

describe('fee periods: end date and reminders', () => {
  it('accepts validUntil only when allowed, on or after the start', () => {
    const body = { payMethod: 'card', rateBp: 150, effectiveFrom: '2026-12-24', validUntil: '2027-06-23' };
    expect(parseFeeBody(body, '2026-12-03')).toEqual({ ok: false, errors: { validUntil: 'unknown_field' } });
    expect(parseFeeBody(body, '2026-12-03', true)).toEqual({ ok: true, plan: { payMethod: 'card', rateBp: 150, effectiveFrom: '2026-12-24', validUntil: '2027-06-23' } });
    expect(parseFeeBody({ ...body, validUntil: '2026-12-20' }, '2026-12-03', true)).toMatchObject({ ok: false, errors: { validUntil: 'out_of_range' } });
    expect(parseFeeBody({ ...body, validUntil: '2030-01-01' }, '2026-12-03', true)).toMatchObject({ ok: false, errors: { validUntil: 'out_of_range' } });
    expect(parseFeeBody({ ...body, validUntil: 'soon' }, '2026-12-03', true)).toMatchObject({ ok: false, errors: { validUntil: 'bad_format' } });
    expect(parseFeeBody({ ...body, validUntil: null }, '2026-12-03', true)).toEqual({ ok: true, plan: { payMethod: 'card', rateBp: 150, effectiveFrom: '2026-12-24' } });
  });
  it('the warning is fixed at 14 days before the end: quiet before, urgent inside, then expired', () => {
    expect(ALERT_DAYS).toEqual([14]);
    const rows = [{ payMethod: 'bank_transfer' as const, rateBp: 100, effectiveFrom: '2026-08-14', validUntil: '2027-02-13' }];
    expect(feeExpiryAlerts(rows, '2026-12-03')).toEqual([]);            // 72 days away
    expect(feeExpiryAlerts(rows, '2027-01-29')).toEqual([]);            // 15 days away
    expect(feeExpiryAlerts(rows, '2027-01-30')).toEqual([{ payMethod: 'bank_transfer', rateBp: 100, validUntil: '2027-02-13', daysLeft: 14, level: 'urgent' }]);
    expect(feeExpiryAlerts(rows, '2027-02-14')[0]).toMatchObject({ daysLeft: -1, level: 'expired' });
  });
  it('with several windows the first is a notice and the narrowest is urgent', () => {
    const rows = [{ payMethod: 'bank_transfer' as const, rateBp: 100, effectiveFrom: '2026-08-14', validUntil: '2027-02-13' }];
    expect(feeExpiryAlerts(rows, '2027-01-14', [30, 14])[0]).toMatchObject({ daysLeft: 30, level: 'notice' });
    expect(feeExpiryAlerts(rows, '2027-01-30', [30, 14])[0]).toMatchObject({ daysLeft: 14, level: 'urgent' });
  });
  it('stays quiet once the next rate (starting the day after the end) is entered, and per method', () => {
    const rows = [
      { payMethod: 'card' as const, rateBp: 143, effectiveFrom: '2026-08-14', validUntil: '2027-02-13' },
      { payMethod: 'card' as const, rateBp: 150, effectiveFrom: '2027-02-14', validUntil: null },
      { payMethod: 'bank_transfer' as const, rateBp: 100, effectiveFrom: '2026-08-14', validUntil: '2027-02-13' },
    ];
    expect(feeExpiryAlerts(rows, '2027-02-01').map((a) => a.payMethod)).toEqual(['bank_transfer']);
    expect(feeExpiryAlerts([{ ...rows[0], validUntil: null }], '2027-02-10')).toEqual([]); // no end date, nothing to confirm
  });
  it('uses custom windows', () => {
    const rows = [{ payMethod: 'card' as const, rateBp: 143, effectiveFrom: '2026-08-14', validUntil: '2027-02-13' }];
    expect(feeExpiryAlerts(rows, '2027-01-14', [7])).toEqual([]);
    expect(feeExpiryAlerts(rows, '2027-02-06', [7])[0]).toMatchObject({ daysLeft: 7, level: 'urgent' });
  });
});
