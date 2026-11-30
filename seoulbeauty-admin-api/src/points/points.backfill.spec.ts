import { planMember } from './points.backfill';

const row = (id: number, type: string, amount: number, extra: Partial<{ referenceType: string; referenceId: number; expiresAt: string }> = {}) =>
  ({ id, type, amount, referenceType: extra.referenceType ?? null, referenceId: extra.referenceId ?? null, expiresAt: extra.expiresAt ?? null });

describe('planMember', () => {
  it('opens a lot per credit and keeps the sum equal to the balance', () => {
    const p = planMember([row(1, 'earn', 100), row(2, 'admin_add', 50, { expiresAt: '2027-01-01' })]);
    expect(p.balance).toBe(150);
    expect(p.lots.reduce((s, l) => s + l.remaining, 0)).toBe(150);
  });

  it('takes a debit from the lot that expires first', () => {
    const p = planMember([row(1, 'earn', 100), row(2, 'earn', 100, { expiresAt: '2027-01-01' }), row(3, 'use', 50)]);
    expect(p.lots.map((l) => l.remaining)).toEqual([100, 50]);
    expect(p.allocs).toEqual([{ pointId: 3, pointIndex: 1, amount: 50 }]);
  });

  it('revokes from the original lot first', () => {
    const p = planMember([
      row(1, 'earn', 100, { referenceType: 'review', referenceId: 7, expiresAt: '2027-06-01' }),
      row(2, 'earn', 100, { expiresAt: '2027-01-01' }),
      row(3, 'earn_cancel', 100, { referenceType: 'review', referenceId: 7 }),
    ]);
    expect(p.lots.map((l) => l.remaining)).toEqual([0, 100]);
  });

  it('a negative balance leaves no open lots', () => {
    const p = planMember([row(1, 'earn', 100), row(2, 'earn_cancel', 150, { referenceType: 'x', referenceId: 1 })]);
    expect(p.balance).toBe(-50);
    expect(p.lots.reduce((s, l) => s + l.remaining, 0)).toBe(0);
    expect(p.uncovered).toBe(0);
  });
});
