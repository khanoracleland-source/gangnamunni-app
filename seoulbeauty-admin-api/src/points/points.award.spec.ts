import { PointsAwardService } from './points.award.service';
import { LedgerPool } from './points.ledger';

type Row = Record<string, unknown>;
const SETTINGS: Row[] = [
  { skey: 'schema_version', sval: '3' }, { skey: 'enabled', sval: '1' }, { skey: 'review_enabled', sval: '1' }, { skey: 'review_default_point', sval: '500' },
  { skey: 'booking_enabled', sval: '1' }, { skey: 'booking_percent', sval: '2' }, { skey: 'expire_days', sval: '0' },
];

/** Answers the few statements the award service and the ledger send; remembers what was written. */
function fake(opts: { paid?: boolean; member?: boolean; price?: number } = {}) {
  const writes: string[] = [];
  const conn = {
    async query(sql: string, v: unknown[] = []) {
      if (/GET_LOCK/.test(sql)) return [[{ acquired: 1 }]];
      if (/RELEASE_LOCK/.test(sql)) return [[{}]];
      if (/FROM gangnamunni_point_settings/.test(sql)) return [SETTINGS];
      if (/FROM g5_member/.test(sql)) return [opts.member === false ? [] : [{ mb_no: 42 }]];
      if (/FROM gangnamunni_bookings/.test(sql)) return [[{ mb_id: 'sb_x', price: opts.price ?? 200000 }]];
      if (/FROM gangnamunni_platform_payments/.test(sql)) return [opts.paid === false ? [] : [{ id: 1 }]];
      if (/SELECT balance/.test(sql)) return [[]];
      if (/SELECT id FROM gangnamunni_points/.test(sql)) return [[]];
      if (/SELECT id, member_id, amount FROM gangnamunni_points/.test(sql)) return [[]];
      if (/^INSERT INTO gangnamunni_points/.test(sql)) { writes.push(`ledger:${v[1]}`); return [{ insertId: 1 }]; }
      throw new Error(`unexpected: ${sql}`);
    },
    async beginTransaction() {}, async commit() {}, async rollback() {}, release() {},
  };
  const pool = { getConnection: async () => conn } as unknown as LedgerPool;
  const svc = new PointsAwardService({ get: () => pool as never });
  return { svc, writes };
}

describe('PointsAwardService', () => {
  const saved = { r: process.env.ADMIN_REVIEWS_POINTS, b: process.env.ADMIN_BOOKINGS_POINTS };
  afterEach(() => { process.env.ADMIN_REVIEWS_POINTS = saved.r; process.env.ADMIN_BOOKINGS_POINTS = saved.b; });

  it('does nothing while the switches are off', async () => {
    delete process.env.ADMIN_REVIEWS_POINTS; delete process.env.ADMIN_BOOKINGS_POINTS;
    const { svc, writes } = fake();
    await svc.reviewApproved(1, 'sb_x'); await svc.bookingCompleted(1); await svc.reviewRemoved(1); await svc.bookingCancelled(1);
    expect(writes).toEqual([]);
  });
  it('pays an approved review to its author', async () => {
    process.env.ADMIN_REVIEWS_POINTS = '1';
    const { svc, writes } = fake();
    await svc.reviewApproved(1, 'sb_x');
    expect(writes).toEqual(['ledger:500']);
  });
  it('skips a review whose author is not a member', async () => {
    process.env.ADMIN_REVIEWS_POINTS = '1';
    const { svc, writes } = fake({ member: false });
    await svc.reviewApproved(1, 'ghost');
    expect(writes).toEqual([]);
  });
  it('pays a completed, paid booking its share of the price', async () => {
    process.env.ADMIN_BOOKINGS_POINTS = '1';
    const { svc, writes } = fake({ price: 200000 });
    await svc.bookingCompleted(5);
    expect(writes).toEqual(['ledger:4000']);
  });
  it('pays nothing for a booking nobody paid for', async () => {
    process.env.ADMIN_BOOKINGS_POINTS = '1';
    const { svc, writes } = fake({ paid: false });
    await svc.bookingCompleted(5);
    expect(writes).toEqual([]);
  });
  it('never throws, even when the write side is missing', async () => {
    process.env.ADMIN_BOOKINGS_POINTS = '1';
    const svc = new PointsAwardService({ get: () => null });
    await expect(svc.bookingCompleted(1)).resolves.toBeUndefined();
  });
});
