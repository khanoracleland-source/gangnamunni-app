import { PointsEarnService } from './points.earn.service';

type Row = Record<string, unknown>;
const SETTINGS: Row[] = [
  { skey: 'schema_version', sval: '3' }, { skey: 'enabled', sval: '1' }, { skey: 'signup_enabled', sval: '1' }, { skey: 'signup_point', sval: '1000' }, { skey: 'expire_days', sval: '365' },
];

function fakeDb(member = true) {
  const inserts: unknown[][] = [];
  const conn = {
    async query(sql: string, v: unknown[] = []) {
      if (/GET_LOCK/.test(sql)) return [[{ acquired: 1 }]];
      if (/RELEASE_LOCK/.test(sql)) return [[{}]];
      if (/FROM gangnamunni_point_settings/.test(sql)) return [SETTINGS];
      if (/SELECT balance/.test(sql)) return [[]];
      if (/SELECT id FROM gangnamunni_points/.test(sql)) return [[]];
      if (/^INSERT INTO gangnamunni_points/.test(sql)) { inserts.push(v); return [{ insertId: 1 }]; }
      throw new Error(`unexpected: ${sql}`);
    },
    async beginTransaction() {}, async commit() {}, async rollback() {}, release() {},
  };
  const db = {
    query: async (sql: string) => { if (/FROM g5_member/.test(sql)) return [member ? [{ mb_no: 9 }] : []]; throw new Error(`unexpected: ${sql}`); },
    getConnection: async () => conn,
  };
  return { db, inserts };
}

describe('PointsEarnService.signedUp', () => {
  const saved = process.env.APP_POINTS_SIGNUP;
  afterEach(() => { if (saved === undefined) delete process.env.APP_POINTS_SIGNUP; else process.env.APP_POINTS_SIGNUP = saved; });

  it('does nothing while APP_POINTS_SIGNUP is off', async () => {
    delete process.env.APP_POINTS_SIGNUP;
    const { db, inserts } = fakeDb();
    await new PointsEarnService(db as never).signedUp('sb_new');
    expect(inserts).toEqual([]);
  });
  it('pays the sign-up points once under the signup reference of the member', async () => {
    process.env.APP_POINTS_SIGNUP = '1';
    const { db, inserts } = fakeDb();
    await new PointsEarnService(db as never).signedUp('sb_new');
    expect(inserts).toHaveLength(1);
    // member, amount, balance, reason, reference type, reference id
    expect(inserts[0].slice(0, 2)).toEqual([9, 1000]);
    expect(inserts[0].slice(4, 6)).toEqual(['signup', 9]);
  });
  it('skips an unknown login id and never throws', async () => {
    process.env.APP_POINTS_SIGNUP = '1';
    const { db, inserts } = fakeDb(false);
    await expect(new PointsEarnService(db as never).signedUp('ghost')).resolves.toBeUndefined();
    expect(inserts).toEqual([]);
    const broken = { query: async () => { throw new Error('down'); }, getConnection: async () => { throw new Error('down'); } };
    await expect(new PointsEarnService(broken as never).signedUp('x')).resolves.toBeUndefined();
  });
});
