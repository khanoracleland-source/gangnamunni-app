import { Inject, Injectable, Logger, Optional, ServiceUnavailableException } from '@nestjs/common';
import { DB_RW, RwDbProvider } from '../db/db.module';
import type { AdminUser } from './admin-session.service';
import { absoluteSeconds, hashToken, idleSeconds, newToken } from './nest-session';

type Row = Record<string, unknown>;
const rowsOf = (res: unknown): Row[] => (Array.isArray(res) && Array.isArray(res[0]) ? (res[0] as Row[]) : []);
const num = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

/** How long a looked-up session is trusted without asking the database again; a sign-out or revocation shows within this time. */
export const NEST_CACHE_MS = 5000;
/** last_seen_at is refreshed at most this often (it only has to be exact to the minute for a day-long idle limit). */
const TOUCH_AFTER_MINUTES = 5;

const LOOKUP = `SELECT s.id AS sid, s.cred_epoch AS s_epoch, (s.last_seen_at < NOW() - INTERVAL ${TOUCH_AFTER_MINUTES} MINUTE) AS stale,
       a.id, a.username, a.name, a.role, a.hospital_id, a.is_active, a.cred_epoch
  FROM gangnamunni_admin_sessions s JOIN gangnamunni_admins a ON a.id = s.admin_id
 WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > NOW() AND s.last_seen_at > NOW() - INTERVAL ? SECOND LIMIT 1`;

/**
 * The panel's own sessions (gangnamunni_admin_sessions). The browser holds a random token; the table holds its SHA-256, so a leaked table
 * is not a set of working sessions. Every lookup re-reads the account: a deactivated account or a changed password (cred_epoch) ends the
 * session, the same rule the PHP admin applies. Fail closed: when the database cannot be asked the request answers 503.
 */
@Injectable()
export class NestSessionStore {
  private readonly log = new Logger('NestSession');
  private readonly cache = new Map<string, { at: number; admin: AdminUser }>();

  constructor(@Optional() @Inject(DB_RW) private readonly rw?: RwDbProvider) {}

  private pool() {
    const pool = this.rw?.get();
    if (!pool) {
      this.log.warn('write pool not configured (DB_RW_USER is empty)');
      throw new ServiceUnavailableException({ error: 'session_unavailable' });
    }
    return pool;
  }

  /** Opens a session for an account whose password was just verified. */
  async create(admin: { id: number; credEpoch: number }, ip: string, userAgent: string): Promise<{ token: string; maxAgeSeconds: number }> {
    const token = newToken();
    const maxAgeSeconds = absoluteSeconds();
    try {
      await this.pool().query(
        'INSERT INTO gangnamunni_admin_sessions (token_hash, admin_id, cred_epoch, ip, user_agent, expires_at) VALUES (?, ?, ?, ?, ?, NOW() + INTERVAL ? SECOND)',
        [hashToken(token), admin.id, admin.credEpoch, ip.slice(0, 45), userAgent.slice(0, 255), maxAgeSeconds],
      );
    } catch (e) {
      if (e instanceof ServiceUnavailableException) throw e;
      this.log.warn(`session insert failed: ${(e as { code?: string }).code ?? 'error'}`);
      throw new ServiceUnavailableException({ error: 'session_unavailable' });
    }
    return { token, maxAgeSeconds };
  }

  /** The admin of a session token, or null when it is unknown, expired, idle too long, revoked, or its account changed. */
  async lookup(token: string): Promise<AdminUser | null> {
    const hash = hashToken(token);
    const now = Date.now();
    const hit = this.cache.get(hash);
    if (hit && now - hit.at < NEST_CACHE_MS) return hit.admin;
    let row: Row | undefined;
    try {
      row = rowsOf(await this.pool().query(LOOKUP, [hash, idleSeconds()]))[0];
    } catch (e) {
      if (e instanceof ServiceUnavailableException) throw e;
      this.log.warn(`session lookup failed: ${(e as { code?: string }).code ?? 'error'}`);
      throw new ServiceUnavailableException({ error: 'session_unavailable' });
    }
    this.cache.delete(hash);
    if (!row) return null;
    if (num(row.is_active) !== 1 || num(row.s_epoch) !== num(row.cred_epoch)) {
      await this.revokeHash(hash);
      return null;
    }
    if (num(row.stale) === 1) await this.pool().query('UPDATE gangnamunni_admin_sessions SET last_seen_at = NOW() WHERE id = ?', [num(row.sid)]).catch(() => undefined);
    const hid = num(row.hospital_id);
    const admin: AdminUser = {
      id: num(row.id), username: String(row.username ?? ''), name: String(row.name ?? ''), role: String(row.role ?? ''), hospitalId: hid > 0 ? hid : null,
    };
    if (this.cache.size > 1000) this.cache.clear();
    this.cache.set(hash, { at: now, admin });
    return admin;
  }

  async revoke(token: string): Promise<void> {
    await this.revokeHash(hashToken(token));
  }

  private async revokeHash(hash: string): Promise<void> {
    this.cache.delete(hash);
    try {
      await this.pool().query('UPDATE gangnamunni_admin_sessions SET revoked_at = NOW() WHERE token_hash = ? AND revoked_at IS NULL', [hash]);
    } catch {
      /* the next lookup revokes it again; the caller already treats the session as ended */
    }
  }
}
