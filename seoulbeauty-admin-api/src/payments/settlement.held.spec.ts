import { heldHospitalsQuery, heldListQuery, heldTotalsQuery, parseHeldQuery, toHeldHospital, toHeldItem } from './settlement.held.logic';

const SUPER = { scope: 'all' as const, hospitalIds: [] };
const OWN = { scope: 'own' as const, hospitalIds: [12] };

describe('settlement A: query parsing', () => {
  it('defaults: soonest treatment first, first page', () => {
    expect(parseHeldQuery({})).toEqual({ hospitalId: 0, sort: 'treatment_time', dir: 'asc', page: 1 });
  });
  it('whitelists sort, direction, hospital and page', () => {
    expect(parseHeldQuery({ sort: 'amount', dir: 'desc', hospital_id: '5', page: '3' })).toEqual({ hospitalId: 5, sort: 'amount', dir: 'desc', page: 3 });
    for (const q of [{ sort: 'amount; DROP TABLE' }, { dir: 'up' }, { hospital_id: '0' }, { page: '0' }, { page: 'x' }]) expect(parseHeldQuery(q)).toHaveProperty('error');
  });
});

describe('settlement A: queries', () => {
  const f = parseHeldQuery({ hospital_id: '12', sort: 'hospital' }) as Parameters<typeof heldListQuery>[1];
  it('keeps out refunded payments, dead bookings and payments that already moved; stays parameterised', () => {
    const q = heldListQuery(OWN, f);
    expect(q.sql).toMatch(/p\.status IN \('paid', 'partially_refunded'\)/);
    expect(q.sql).toMatch(/NOT IN \('cancelled', 'refunded', 'no_show'\)/);
    expect(q.sql).toMatch(/m\.payment_id IS NULL/);
    expect(q.sql).not.toMatch(/SELECT \*/);
    expect(q.sql).not.toMatch(/12/);
    expect(q.values).toContain(12);
    expect(q.values.slice(-2)).toEqual([20, 0]);
  });
  it('the order comes from a fixed table, never from the request', () => {
    expect(heldListQuery(SUPER, parseHeldQuery({ sort: 'paid_at', dir: 'desc' }) as Parameters<typeof heldListQuery>[1]).sql).toMatch(/ORDER BY p\.paid_at DESC/);
  });
  it('the hospital list ignores the chosen hospital and lists only hospitals that hold money', () => {
    const q = heldHospitalsQuery(OWN);
    expect(q.sql).toMatch(/GROUP BY p\.hospital_id/);
    expect(q.values).toContain(12);
  });
  it('totals use the same conditions as the list', () => {
    expect(heldTotalsQuery(SUPER, f).sql).toMatch(/m\.payment_id IS NULL/);
  });
  it('a hospital account with no hospital reads nothing', () => {
    expect(heldListQuery({ scope: 'own', hospitalIds: [] }, f).sql).toMatch(/1 = 0/);
  });
});

describe('settlement A: rows', () => {
  it('flags a payment without a recorded method as blocked', () => {
    const base = { id: 1, booking_id: 2, hospital_id: 3, hospital_name: 'Aura', patient_name: 'Kim', treatment_name: 'Laser', amount: '50000', paid_at: '2026-12-03 15:00:00', booking_status: 'confirmed', booking_date: '2026-12-15', booking_time: '16:00:00' };
    expect(toHeldItem({ ...base, pay_method: 'card' })).toMatchObject({ blocked: null, completed: false, visitTime: '16:00', amount: 50000 });
    expect(toHeldItem({ ...base, pay_method: '' }).blocked).toBe('no_method');
    expect(toHeldItem({ ...base, pay_method: 'bank_transfer', booking_status: 'completed' }).completed).toBe(true);
  });
  it('hospital row', () => {
    expect(toHeldHospital({ hospital_id: 3, hospital_name: 'Aura', cnt: '2', amount: '90000', next_visit: '2026-12-15' })).toEqual({ hospitalId: 3, hospitalName: 'Aura', payments: 2, amount: 90000, nextVisit: '2026-12-15' });
  });
});
