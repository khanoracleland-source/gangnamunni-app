import { BadRequestException, HttpException, Inject, Injectable, Logger, Optional, ServiceUnavailableException } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { DB_RW, RwConnection, RwDb, RwDbProvider } from '../db/db.module';
import { MIN_PASSWORD_LENGTH } from '../admins/admins.logic';
import { AdminLoginService, PANEL_ROLES } from './admin-login.service';
import { AdminMailService } from './admin-mail.service';
import {
  codeHash, isEmail, mailConfigured, MAX_PASSWORD_BYTES, newCode, newTicket, RateWindow, RESET_CODE_MINUTES, RESET_COOLDOWN_SECONDS, RESET_MAX_ATTEMPTS,
  RESET_TICKET_MINUTES, resetMail, sameHash, ticketHash,
} from './admin-reset.logic';

type Row = Record<string, unknown>;
const rowsOf = (res: unknown): Row[] => (Array.isArray(res) && Array.isArray(res[0]) ? (res[0] as Row[]) : []);
const num = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const affected = (res: unknown): number => num((Array.isArray(res) ? (res[0] as { affectedRows?: unknown } | undefined) : undefined)?.affectedRows);

/**
 * Forgotten password, three steps: a code is mailed to the account's e-mail (request), the code is typed in (verify; 5 wrong guesses burn it),
 * a new password is set with the ticket the right code earned (confirm). Request answers the same whether or not the account exists. Only
 * hashes of codes and tickets are stored. A new password raises cred_epoch and ends every session of the account.
 */
@Injectable()
export class AdminResetService {
  private readonly log = new Logger('AdminReset');
  private readonly reqByIp = new RateWindow(5, 10 * 60_000);
  private readonly reqByLogin = new RateWindow(3, 10 * 60_000);
  private readonly verifyByIp = new RateWindow(20, 15 * 60_000);
  private readonly verifyByLogin = new RateWindow(10, 15 * 60_000);
  private readonly confirmByIp = new RateWindow(10, 15 * 60_000);

  constructor(
    private readonly accounts: AdminLoginService,
    private readonly mail: AdminMailService,
    @Optional() @Inject(DB_RW) private readonly rw?: RwDbProvider,
  ) {}

  private pool(): RwDb {
    const pool = this.rw?.get();
    if (!pool) throw new ServiceUnavailableException({ error: 'reset_unavailable' });
    return pool;
  }
  private tooMany(): never { throw new HttpException({ error: 'too_many' }, 429); }
  private async db<T>(fn: () => Promise<T>): Promise<T> {
    try { return await fn(); } catch (e) {
      if (e instanceof HttpException) throw e;
      this.log.warn(`database error: ${(e as { code?: string }).code ?? 'error'}`);
      throw new ServiceUnavailableException({ error: 'reset_unavailable' });
    }
  }

  async request(login: string, ip: string): Promise<void> {
    if (!mailConfigured()) { this.log.warn('SMTP_PASSWORD is not set'); throw new ServiceUnavailableException({ error: 'reset_unavailable' }); }
    if (!this.reqByIp.hit(ip) || !this.reqByLogin.hit(login.toLowerCase())) this.tooMany();
    const pool = this.pool();
    await this.db(async () => {
      const acc = await this.accounts.find(login);
      const email = acc ? String(acc.email ?? '').trim() : '';
      if (!acc || !PANEL_ROLES.includes(String(acc.role ?? '')) || !isEmail(email)) { this.log.log('reset requested: no usable account'); return; }
      const id = num(acc.id);
      const recent = rowsOf(await pool.query('SELECT id FROM gangnamunni_admin_reset_codes WHERE admin_id = ? AND created_at > NOW() - INTERVAL ? SECOND LIMIT 1', [id, RESET_COOLDOWN_SECONDS]))[0];
      if (recent) return;
      const code = newCode();
      await pool.query('UPDATE gangnamunni_admin_reset_codes SET used_at = NOW() WHERE admin_id = ? AND used_at IS NULL', [id]);
      const ins = await pool.query(
        'INSERT INTO gangnamunni_admin_reset_codes (admin_id, code_hash, ip, expires_at) VALUES (?, ?, ?, NOW() + INTERVAL ? MINUTE)',
        [id, codeHash(id, code), ip.slice(0, 45), RESET_CODE_MINUTES],
      );
      const rowId = num((Array.isArray(ins) ? (ins[0] as { insertId?: unknown }) : undefined)?.insertId);
      // Sent in the background so the answer takes the same time for an unknown account; a mail that was not accepted burns the code.
      const { subject, html } = resetMail(String(acc.name ?? ''), code);
      void this.mail.send(email, subject, html).then(async (ok) => {
        if (ok) { this.log.log(`reset code sent: admin=${id}`); return; }
        this.log.warn(`reset code not sent: admin=${id}`);
        if (rowId > 0) await pool.query('UPDATE gangnamunni_admin_reset_codes SET used_at = NOW() WHERE id = ?', [rowId]).catch(() => undefined);
      });
    });
  }

  /** The ticket for the new-password step, or 400 invalid_code (the same answer for an unknown account, a wrong, an old and a burned code). */
  async verify(login: string, code: string, ip: string): Promise<string> {
    if (!this.verifyByIp.hit(ip) || !this.verifyByLogin.hit(login.toLowerCase())) this.tooMany();
    const pool = this.pool();
    return this.db(async () => {
      const acc = await this.accounts.find(login);
      if (!acc || !PANEL_ROLES.includes(String(acc.role ?? ''))) throw new BadRequestException({ error: 'invalid_code' });
      const id = num(acc.id);
      const row = rowsOf(await pool.query(
        'SELECT id, code_hash FROM gangnamunni_admin_reset_codes WHERE admin_id = ? AND used_at IS NULL AND ticket_hash IS NULL AND expires_at > NOW() AND attempts < ? ORDER BY id DESC LIMIT 1',
        [id, RESET_MAX_ATTEMPTS],
      ))[0];
      if (!row) throw new BadRequestException({ error: 'invalid_code' });
      // The guess is counted before it is compared, so parallel requests cannot get more than RESET_MAX_ATTEMPTS tries.
      if (affected(await pool.query('UPDATE gangnamunni_admin_reset_codes SET attempts = attempts + 1 WHERE id = ? AND attempts < ?', [num(row.id), RESET_MAX_ATTEMPTS])) !== 1) throw new BadRequestException({ error: 'invalid_code' });
      if (!sameHash(String(row.code_hash ?? ''), codeHash(id, code))) throw new BadRequestException({ error: 'invalid_code' });
      const ticket = newTicket();
      const set = await pool.query('UPDATE gangnamunni_admin_reset_codes SET ticket_hash = ?, verified_at = NOW() WHERE id = ? AND ticket_hash IS NULL AND used_at IS NULL', [ticketHash(ticket), num(row.id)]);
      if (affected(set) !== 1) throw new BadRequestException({ error: 'invalid_code' });
      return ticket;
    });
  }

  async confirm(ticket: string, password: string, ip: string): Promise<void> {
    if (!this.confirmByIp.hit(ip)) this.tooMany();
    if (password.length < MIN_PASSWORD_LENGTH || Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) throw new BadRequestException({ error: 'invalid_password' });
    const pool = this.pool();
    // $2y$ is the same algorithm as the $2b$ bcryptjs writes; it is the prefix PHP's password_hash uses. Done before the transaction: it is slow on purpose.
    const hash = (await bcrypt.hash(password, 10)).replace(/^\$2[ab]\$/, '$2y$');
    await this.db(async () => {
      const conn: RwConnection = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const found = (await conn.query(
          'SELECT id, admin_id FROM gangnamunni_admin_reset_codes WHERE ticket_hash = ? AND used_at IS NULL AND verified_at > NOW() - INTERVAL ? MINUTE LIMIT 1 FOR UPDATE',
          [ticketHash(ticket), RESET_TICKET_MINUTES],
        )) as unknown;
        const row = rowsOf(found)[0];
        if (!row) throw new BadRequestException({ error: 'invalid_ticket' });
        const adminId = num(row.admin_id);
        if (affected(await conn.query('UPDATE gangnamunni_admins SET password = ?, cred_epoch = cred_epoch + 1 WHERE id = ? AND is_active = 1', [hash, adminId])) !== 1) throw new BadRequestException({ error: 'invalid_ticket' });
        await conn.query('UPDATE gangnamunni_admin_reset_codes SET used_at = NOW() WHERE admin_id = ? AND used_at IS NULL', [adminId]);
        await conn.query('UPDATE gangnamunni_admin_sessions SET revoked_at = NOW() WHERE admin_id = ? AND revoked_at IS NULL', [adminId]);
        await conn.commit();
        this.log.log(`password reset: admin=${adminId}`);
      } catch (e) {
        await conn.rollback().catch(() => undefined);
        throw e;
      } finally {
        conn.release();
      }
    });
  }
}
