/** Pure parts of the points page: what may be saved and granted, how it is validated, and the read queries. No database access here. */
import { num, Query, str } from '../hospitals/hospitals.logic';

export const POINTS_PER_PAGE = 20;
const MAX_PAGE = 100_000;
/** Largest single manual grant or deduction (the ledger column is a 32-bit integer). */
export const MAX_GRANT_AMOUNT = 10_000_000;
export const MIN_REASON = 2;
export const MAX_REASON = 200;
export const MAX_MEMBER_REF = 30;
/** Same as the PHP ledger (points_ensure_schema): older point tables are not read or written. */
export const POINTS_SCHEMA_VERSION = 3;

export interface Paging { page: number; perPage: number }
export const pagingOf = (src: Record<string, unknown>): Paging => {
  const n = Number(Array.isArray(src.page) ? src.page[0] : src.page);
  return { page: Number.isInteger(n) && n >= 1 ? Math.min(n, MAX_PAGE) : 1, perPage: POINTS_PER_PAGE };
};
const offsetOf = (p: Paging): number => (p.page - 1) * p.perPage;
export interface Page<T> { items: T[]; total: number; page: number; perPage: number }
export const pageOf = <T>(p: Paging, total: number, items: T[]): Page<T> => ({ items, total, page: p.page, perPage: p.perPage });

// ---- settings --------------------------------------------------------------------------------------------------

export const BASIC_SWITCHES = ['enabled', 'signup_enabled', 'review_enabled', 'booking_enabled'] as const;
export const BASIC_INTS = ['signup_point', 'review_default_point', 'expire_days'] as const;
export const V2_SWITCHES = ['v2_policy_enabled', 'v2_expire_job_enabled', 'v2_point_use_enabled', 'v2_progress_enabled', 'v2_first_review_enabled'] as const;
export const V2_INTS = [
  'v2_expire_days', 'v2_monthly_cap', 'v2_review_photo_point', 'v2_review_receipt_point', 'v2_review_first_point', 'v2_first_yearly_cap',
  'v2_progress_procedure_point', 'v2_progress_surgery_point', 'v2_progress_procedure_entries', 'v2_progress_surgery_entries', 'v2_progress_resubmit_days',
  'v2_pay_tier1_under', 'v2_pay_tier1_point', 'v2_pay_tier2_under', 'v2_pay_tier2_point', 'v2_pay_tier3_point', 'v2_point_use_min_pay', 'v2_hold_ttl_minutes',
] as const;
/** What the form shows while the setting row does not exist yet (the same defaults the PHP page shows). */
export const BASIC_DEFAULTS: Record<string, number> = { enabled: 0, signup_enabled: 1, review_enabled: 1, booking_enabled: 0, signup_point: 0, review_default_point: 0, booking_percent: 0, expire_days: 0 };
export const V2_DEFAULTS: Record<string, number> = {
  v2_policy_enabled: 0, v2_expire_job_enabled: 0, v2_point_use_enabled: 0, v2_progress_enabled: 0, v2_first_review_enabled: 0,
  v2_expire_days: 90, v2_monthly_cap: 3, v2_review_photo_point: 3000, v2_review_receipt_point: 3000, v2_review_first_point: 10000, v2_first_yearly_cap: 5,
  v2_progress_procedure_point: 6000, v2_progress_surgery_point: 15000, v2_progress_procedure_entries: 3, v2_progress_surgery_entries: 10, v2_progress_resubmit_days: 30,
  v2_pay_tier1_under: 50000, v2_pay_tier1_point: 3000, v2_pay_tier2_under: 100000, v2_pay_tier2_point: 5000, v2_pay_tier3_point: 10000, v2_point_use_min_pay: 1000, v2_hold_ttl_minutes: 60,
};
const MAX_SETTING = 100_000_000;
const MAX_PERCENT = 100;
/** gangnamunni_point_settings.sval is VARCHAR(100): a longer list would be cut or refused by the database. */
export const MAX_HOLIDAYS_LENGTH = 100;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export type Errors = Record<string, string>;
export type Plan = { ok: true; pairs: Record<string, string> } | { ok: false; errors: Errors };

const isObject = (b: unknown): b is Record<string, unknown> => !!b && typeof b === 'object' && !Array.isArray(b);
/** A whole number from 0 to `max`, sent as a number or as digits. */
const wholeNumber = (v: unknown, max: number): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,12}$/.test(v.trim()) ? Number(v.trim()) : NaN;
  return Number.isInteger(n) && n >= 0 && n <= max ? n : null;
};
const isDate = (d: string): boolean => {
  if (!DATE_RE.test(d)) return false;
  const t = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
};

/** Refuses a key outside `allowed`, never ignores it (a key named __proto__ is reported too). */
function unknownKeys(b: Record<string, unknown>, allowed: readonly string[]): [string, string][] {
  return Object.keys(b).filter((k) => !allowed.includes(k)).map((k) => [k, 'not_allowed']);
}

/** Basic settings: every switch (true/false), every whole number and the booking percent (0-100, one decimal) must be present. */
export function planSettings(body: unknown): Plan {
  if (!isObject(body)) return { ok: false, errors: { body: 'bad_format' } };
  const allowed = [...BASIC_SWITCHES, ...BASIC_INTS, 'booking_percent'];
  const found = unknownKeys(body, allowed);
  const pairs: Record<string, string> = {};
  for (const k of BASIC_SWITCHES) {
    if (!(k in body)) found.push([k, 'required']);
    else if (typeof body[k] !== 'boolean') found.push([k, 'bad_format']);
    else pairs[k] = body[k] ? '1' : '0';
  }
  for (const k of BASIC_INTS) {
    if (!(k in body)) { found.push([k, 'required']); continue; }
    const n = wholeNumber(body[k], MAX_SETTING);
    if (n === null) found.push([k, 'bad_format']);
    else pairs[k] = String(n);
  }
  if (!('booking_percent' in body)) found.push(['booking_percent', 'required']);
  else {
    const raw = body.booking_percent;
    const n = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\d{1,3}(\.\d)?$/.test(raw.trim()) ? Number(raw.trim()) : NaN;
    if (!Number.isFinite(n) || n < 0 || n > MAX_PERCENT || Math.round(n * 10) !== n * 10 && Math.abs(Math.round(n * 10) - n * 10) > 1e-9) found.push(['booking_percent', 'bad_format']);
    else pairs.booking_percent = String(Math.round(n * 10) / 10);
  }
  return found.length ? { ok: false, errors: Object.fromEntries(found) } : { ok: true, pairs };
}

/**
 * v2 settings: all five switches, any of the whole numbers (the ones sent are saved), the holiday list as text.
 * While the lots are not rebuilt (lotsReady false) the expire job and the point use are saved off whatever was sent, like the PHP page.
 */
export function planV2(body: unknown, lotsReady: boolean): Plan {
  if (!isObject(body)) return { ok: false, errors: { body: 'bad_format' } };
  const found = unknownKeys(body, [...V2_SWITCHES, ...V2_INTS, 'v2_holidays']);
  const pairs: Record<string, string> = {};
  for (const k of V2_SWITCHES) {
    if (!(k in body)) found.push([k, 'required']);
    else if (typeof body[k] !== 'boolean') found.push([k, 'bad_format']);
    else pairs[k] = body[k] ? '1' : '0';
  }
  for (const k of V2_INTS) {
    if (!(k in body)) continue;
    const n = wholeNumber(body[k], MAX_SETTING);
    if (n === null) found.push([k, 'bad_format']);
    else pairs[k] = String(n);
  }
  if ('v2_holidays' in body) {
    if (typeof body.v2_holidays !== 'string' || body.v2_holidays.length > MAX_HOLIDAYS_LENGTH) found.push(['v2_holidays', 'bad_format']);
    else {
      const parts = body.v2_holidays.split(',').map((d) => d.trim()).filter((d) => d !== '');
      if (!parts.every(isDate)) found.push(['v2_holidays', 'bad_format']);
      else pairs.v2_holidays = [...new Set(parts)].sort().join(',');
    }
  } else pairs.v2_holidays = '';
  if (!lotsReady) { pairs.v2_expire_job_enabled = '0'; pairs.v2_point_use_enabled = '0'; }
  return found.length ? { ok: false, errors: Object.fromEntries(found) } : { ok: true, pairs };
}

/** Answer of GET settings from the stored key/value rows. */
export function buildSettings(rows: Record<string, unknown>[]) {
  const kv: Record<string, string> = {};
  for (const r of rows) kv[str(r.skey)] = str(r.sval);
  const read = (k: string, d: number): number => { const n = Number(kv[k]); return k in kv && Number.isFinite(n) ? n : d; };
  const basic: Record<string, number | boolean> = {};
  for (const k of BASIC_SWITCHES) basic[k] = read(k, BASIC_DEFAULTS[k]) === 1;
  for (const k of BASIC_INTS) basic[k] = read(k, BASIC_DEFAULTS[k]);
  basic.booking_percent = read('booking_percent', BASIC_DEFAULTS.booking_percent);
  const v2: Record<string, number | boolean | string> = {};
  for (const k of V2_SWITCHES) v2[k] = read(k, V2_DEFAULTS[k]) === 1;
  for (const k of V2_INTS) v2[k] = read(k, V2_DEFAULTS[k]);
  v2.v2_holidays = kv.v2_holidays ?? '';
  return {
    schemaVersion: read('schema_version', 0), v2Schema: read('v2_schema_version', 0) >= 1, lotsReady: read('lots_ready', 0) === 1,
    basic, v2,
  };
}

// ---- manual grant ----------------------------------------------------------------------------------------------

export interface GrantPlan { member: string; direction: 'add' | 'sub'; amount: number; reason: string }
export type GrantResult = { ok: true; plan: GrantPlan } | { ok: false; errors: Errors };

/** Length in characters (not UTF-16 units), so one emoji or Hangul syllable counts once like the VARCHAR column does. */
const charLength = (v: string): number => [...v].length;
// Any control character (NUL, line breaks, tabs) in the member reference or in the reason is refused.
const CONTROL_RE = /[\x00-\x1f\x7f]/;

/** Body of a manual grant: member (mb_id or mb_no), direction, amount and a reason that is required. */
export function planGrant(body: unknown): GrantResult {
  if (!isObject(body)) return { ok: false, errors: { body: 'bad_format' } };
  const found = unknownKeys(body, ['member', 'direction', 'amount', 'reason']);
  const member = typeof body.member === 'string' ? body.member.trim() : typeof body.member === 'number' && Number.isInteger(body.member) ? String(body.member) : '';
  if (!('member' in body)) found.push(['member', 'required']);
  else if (member === '' || charLength(member) > MAX_MEMBER_REF || CONTROL_RE.test(member)) found.push(['member', 'bad_format']);
  const direction = body.direction;
  if (!('direction' in body)) found.push(['direction', 'required']);
  else if (direction !== 'add' && direction !== 'sub') found.push(['direction', 'bad_format']);
  let amount = 0;
  if (!('amount' in body)) found.push(['amount', 'required']);
  else {
    const n = wholeNumber(body.amount, MAX_GRANT_AMOUNT);
    if (n === null || n < 1) found.push(['amount', 'bad_format']);
    else amount = n;
  }
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (!('reason' in body) || reason === '') found.push(['reason', 'required']);
  else if (typeof body.reason !== 'string' || charLength(reason) < MIN_REASON || charLength(reason) > MAX_REASON || CONTROL_RE.test(reason)) found.push(['reason', 'bad_format']);
  if (found.length) return { ok: false, errors: Object.fromEntries(found) };
  return { ok: true, plan: { member, direction: direction as 'add' | 'sub', amount, reason } };
}

/** When a credit expires: the v2 rule while it is on, else the basic setting; 0 means never. YYYY-MM-DD in Korea time. */
export function expiryOf(days: number, now: Date = new Date()): string | null {
  if (!Number.isInteger(days) || days <= 0) return null;
  const kst = new Date(now.getTime() + 9 * 3600_000 + days * 86_400_000);
  return kst.toISOString().slice(0, 10);
}

// ---- read queries ------------------------------------------------------------------------------------------------

export const settingsQuery = (): Query => ({ sql: 'SELECT skey, sval FROM gangnamunni_point_settings', values: [] });

export const ledgerCountQuery = (): Query => ({ sql: 'SELECT COUNT(*) AS cnt FROM gangnamunni_points', values: [] });
export const ledgerListQuery = (p: Paging): Query => ({
  sql: `SELECT p.id, p.member_id, m.mb_id, m.mb_nick, m.mb_email, p.type, p.amount, p.balance, p.reason, p.created_at
        FROM gangnamunni_points p LEFT JOIN g5_member m ON m.mb_no = p.member_id ORDER BY p.created_at DESC, p.id DESC LIMIT ?, ?`,
  values: [offsetOf(p), p.perPage],
});

/** Balance of each member = the balance column of the member's last ledger row. */
export const topQuery = (limit: number): Query => ({
  sql: `SELECT p.member_id, m.mb_id, m.mb_nick, m.mb_email, p.balance, c.tx_count
        FROM gangnamunni_points p
        JOIN (SELECT member_id, MAX(id) AS mid, COUNT(*) AS tx_count FROM gangnamunni_points GROUP BY member_id) c ON c.member_id = p.member_id AND c.mid = p.id
        LEFT JOIN g5_member m ON m.mb_no = p.member_id ORDER BY p.balance DESC, p.member_id LIMIT ?`,
  values: [limit],
});

/** LIKE pattern for "contains": the wildcards of the typed text are escaped so they match themselves. */
const containing = (s: string): string => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/**
 * The member filter of the audit list: the login id matches exactly, the nickname and the e-mail match by a part of them, and digits also
 * match the member number. The nickname and the e-mail come from the member table, joined as `m` (the audit table is `a`).
 */
function auditWhere(member: string): Query {
  const m = member.trim();
  if (m === '') return { sql: '1 = 1', values: [] };
  const like = containing(m);
  return /^\d{1,10}$/.test(m)
    ? { sql: '(a.member_no = ? OR a.member_id = ? OR m.mb_nick LIKE ? OR m.mb_email LIKE ?)', values: [Number(m), m, like, like] }
    : { sql: '(a.member_id = ? OR m.mb_nick LIKE ? OR m.mb_email LIKE ?)', values: [m, like, like] };
}
const AUDIT_FROM = 'FROM gangnamunni_point_admin_audit a LEFT JOIN g5_member m ON m.mb_no = a.member_no';
export const grantCountQuery = (member: string): Query => {
  const w = auditWhere(member);
  return { sql: `SELECT COUNT(*) AS cnt ${AUDIT_FROM} WHERE ${w.sql}`, values: w.values };
};
export const grantListQuery = (member: string, p: Paging): Query => {
  const w = auditWhere(member);
  return {
    sql: `SELECT a.id, a.admin_id, a.admin_username, a.admin_role, a.member_no, a.member_id, m.mb_nick, m.mb_email, a.direction, a.amount, a.reason, a.balance_before, a.balance_after, a.point_id, a.created_at
          ${AUDIT_FROM} WHERE ${w.sql} ORDER BY a.created_at DESC, a.id DESC LIMIT ?, ?`,
    values: [...w.values, offsetOf(p), p.perPage],
  };
};

export const MEMBER_PICK_LIMIT = 8;
/**
 * The member picker of the grant dialog: a member who has not left, found by the exact login id, the member number (digits), or a part of
 * the nickname or the e-mail. Exact hits come first. Parameters only.
 */
export const memberPickQuery = (text: string): Query => {
  const q = text.trim();
  const like = containing(q);
  const digits = /^\d{1,10}$/.test(q);
  const exact = digits ? '(mb_id = ? OR mb_no = ?)' : 'mb_id = ?';
  const ref = digits ? [q, Number(q)] : [q];
  return {
    sql: `SELECT mb_no, mb_id, mb_nick, mb_email FROM g5_member
          WHERE (mb_leave_date IS NULL OR mb_leave_date = '') AND (${exact} OR mb_nick LIKE ? OR mb_email LIKE ?)
          ORDER BY (${exact}) DESC, mb_no DESC LIMIT ?`,
    values: [...ref, like, like, ...ref, MEMBER_PICK_LIMIT],
  };
};
export const buildMemberPick = (rows: Record<string, unknown>[]) =>
  rows.map((r) => ({ memberNo: num(r.mb_no), memberId: str(r.mb_id), nick: str(r.mb_nick), email: str(r.mb_email) }));

const CREDIT = ['earn', 'refund', 'admin_add', 'admin'];
export const isCredit = (type: string): boolean => CREDIT.includes(type);

export const buildLedger = (p: Paging, total: number, rows: Record<string, unknown>[]) =>
  pageOf(p, total, rows.map((r) => ({
    id: num(r.id), memberNo: num(r.member_id), memberId: str(r.mb_id), nick: str(r.mb_nick), email: str(r.mb_email), type: str(r.type), direction: isCredit(str(r.type)) ? 'in' : 'out',
    amount: num(r.amount), balance: num(r.balance), reason: str(r.reason), createdAt: str(r.created_at),
  })));
export const buildTop = (rows: Record<string, unknown>[]) =>
  rows.map((r) => ({ memberNo: num(r.member_id), memberId: str(r.mb_id), nick: str(r.mb_nick), email: str(r.mb_email), balance: num(r.balance), txCount: num(r.tx_count) }));
export const buildGrants = (p: Paging, total: number, rows: Record<string, unknown>[]) =>
  pageOf(p, total, rows.map((r) => ({
    id: num(r.id), adminId: num(r.admin_id), adminUsername: str(r.admin_username), adminRole: str(r.admin_role), memberNo: num(r.member_no), memberId: str(r.member_id), nick: str(r.mb_nick), email: str(r.mb_email),
    direction: str(r.direction), amount: num(r.amount), reason: str(r.reason), balanceBefore: num(r.balance_before), balanceAfter: num(r.balance_after),
    pointId: r.point_id === null || r.point_id === undefined ? null : num(r.point_id), createdAt: str(r.created_at),
  })));
