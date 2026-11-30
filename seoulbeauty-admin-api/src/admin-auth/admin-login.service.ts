import { Inject, Injectable, Logger, Optional, ServiceUnavailableException } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { DB_RW, RwDbProvider } from '../db/db.module';
import type { AdminUser } from './admin-session.service';
import { HOSPITAL_ROLES, SUPER_ADMIN_ROLE } from './admin.guard';
import { LoginLimiter } from './nest-session';
import { NestSessionStore } from './nest-session.store';

type Row = Record<string, unknown>;
const rowsOf = (res: unknown): Row[] => (Array.isArray(res) && Array.isArray(res[0]) ? (res[0] as Row[]) : []);
const num = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

const ADMIN_COLUMNS = 'id, username, name, email, password, role, hospital_id, is_active, cred_epoch';
/** The roles this panel serves (the guards refuse every other one): such an account gets no session at all. */
export const PANEL_ROLES = [SUPER_ADMIN_ROLE, ...HOSPITAL_ROLES];

export type LoginResult =
  | { ok: true; token: string; maxAgeSeconds: number; admin: AdminUser }
  | { ok: false; reason: 'invalid' }
  | { ok: false; reason: 'role' }
  | { ok: false; reason: 'blocked'; retryAfter: number };

/** Hash compared when the account does not exist, so a missing account takes as long as a wrong password. */
let dummyHash: string | null = null;
const dummy = (): string => (dummyHash ??= bcrypt.hashSync('not-a-real-password', 10));

@Injectable()
export class AdminLoginService {
  private readonly log = new Logger('AdminLogin');
  private readonly limiter = new LoginLimiter();

  constructor(private readonly sessions: NestSessionStore, @Optional() @Inject(DB_RW) private readonly rw?: RwDbProvider) {}

  private pool() {
    const pool = this.rw?.get();
    if (!pool) throw new ServiceUnavailableException({ error: 'session_unavailable' });
    return pool;
  }

  /** The same lookup order as the PHP admin: login id, e-mail, then the member whose id or e-mail it is. Only active accounts. */
  private async find(login: string): Promise<Row | null> {
    const pool = this.pool();
    const byUsername = rowsOf(await pool.query(`SELECT ${ADMIN_COLUMNS} FROM gangnamunni_admins WHERE username = ? AND is_active = 1 LIMIT 1`, [login]))[0];
    if (byUsername) return byUsername;
    const byEmail = rowsOf(await pool.query(`SELECT ${ADMIN_COLUMNS} FROM gangnamunni_admins WHERE email = ? AND is_active = 1 LIMIT 1`, [login]))[0];
    if (byEmail) return byEmail;
    const member = rowsOf(await pool.query('SELECT mb_email FROM g5_member WHERE mb_id = ? OR mb_email = ? LIMIT 1', [login, login]))[0];
    const email = String(member?.mb_email ?? '');
    if (email === '') return null;
    return rowsOf(await pool.query(`SELECT ${ADMIN_COLUMNS} FROM gangnamunni_admins WHERE (username = ? OR email = ?) AND is_active = 1 LIMIT 1`, [email, email]))[0] ?? null;
  }

  async login(input: { login: string; password: string; ip: string; userAgent: string }): Promise<LoginResult> {
    const wait = this.limiter.blocked(input.ip, input.login);
    if (wait > 0) return { ok: false, reason: 'blocked', retryAfter: wait };
    let row: Row | null;
    try {
      row = await this.find(input.login);
    } catch (e) {
      if (e instanceof ServiceUnavailableException) throw e;
      this.log.warn(`account lookup failed: ${(e as { code?: string }).code ?? 'error'}`);
      throw new ServiceUnavailableException({ error: 'session_unavailable' });
    }
    const stored = row ? String(row.password ?? '') : '';
    let match = false;
    try {
      match = await bcrypt.compare(input.password, stored !== '' ? stored : dummy());
    } catch {
      match = false;
    }
    if (!row || stored === '' || !match) {
      this.limiter.failed(input.ip, input.login);
      return { ok: false, reason: 'invalid' };
    }
    const role = String(row.role ?? '');
    if (!PANEL_ROLES.includes(role)) {
      this.log.log(`login refused (role not served): admin=${num(row.id)}`);
      return { ok: false, reason: 'role' };
    }
    const created = await this.sessions.create({ id: num(row.id), credEpoch: num(row.cred_epoch) }, input.ip, input.userAgent);
    this.limiter.succeeded(input.login);
    const hid = num(row.hospital_id);
    this.log.log(`login: admin=${num(row.id)} role=${role}`);
    return {
      ok: true, token: created.token, maxAgeSeconds: created.maxAgeSeconds,
      admin: { id: num(row.id), username: String(row.username ?? ''), name: String(row.name ?? ''), role, hospitalId: hid > 0 ? hid : null },
    };
  }
}
