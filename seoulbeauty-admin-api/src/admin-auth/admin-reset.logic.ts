import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

/** The code mailed to the admin, and how long it stays usable. */
export const RESET_CODE_MINUTES = 10;
/** After the right code, the new-password form may be submitted for this long. */
export const RESET_TICKET_MINUTES = 10;
/** Wrong guesses a single code survives. */
export const RESET_MAX_ATTEMPTS = 5;
/** A second code for the same account is not sent before this many seconds have passed. */
export const RESET_COOLDOWN_SECONDS = 60;
/** bcrypt reads only the first 72 bytes, so a longer password would silently be cut. */
export const MAX_PASSWORD_BYTES = 72;

/** Password reset is its own switch on top of the panel's sessions: ADMIN_NEST_RESET=1 (and the mail password must be set). */
export const resetEnabled = (): boolean => process.env.ADMIN_NEST_RESET === '1';
export const mailConfigured = (): boolean => (process.env.SMTP_PASSWORD || '') !== '';

export const newCode = (): string => String(randomInt(0, 1_000_000)).padStart(6, '0');
export const newTicket = (): string => randomBytes(32).toString('hex');

/** Only the hash of a code or ticket is stored; the account id is part of the code's hash so one code cannot be replayed on another account. */
export const codeHash = (adminId: number, code: string): string => createHash('sha256').update(`${adminId}:${code}:${process.env.ADMIN_RESET_PEPPER || ''}`).digest('hex');
export const ticketHash = (ticket: string): string => createHash('sha256').update(`ticket:${ticket}`).digest('hex');

export function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a, 'hex');
  const y = Buffer.from(b, 'hex');
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

/** The six digits as typed (spaces dropped), or null. */
export function codeOf(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const c = v.replace(/\s+/g, '');
  return /^\d{6}$/.test(c) ? c : null;
}
export function ticketOf(v: unknown): string | null {
  return typeof v === 'string' && /^[0-9a-f]{64}$/.test(v) ? v : null;
}

export const isEmail = (v: string): boolean => v.length <= 254 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(v);

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/** Korean first, English below: the panel is used in both. */
export function resetMail(name: string, code: string): { subject: string; html: string } {
  const who = esc(name.trim());
  return {
    subject: '[서울미녀 관리자] 비밀번호 재설정 인증 코드 / Password reset code',
    html:
      `<p>${who ? `${who}님, ` : ''}관리자 비밀번호 재설정 인증 코드입니다.</p>` +
      `<p style="font-size:28px;font-weight:700;letter-spacing:6px">${esc(code)}</p>` +
      `<p>${RESET_CODE_MINUTES}분 안에 로그인 화면에 입력해 주세요. 요청하지 않으셨다면 이 메일을 무시하세요.</p>` +
      `<hr><p>Your admin password reset code is above. Enter it on the sign-in page within ${RESET_CODE_MINUTES} minutes. If you did not ask for it, ignore this e-mail.</p>`,
  };
}

/** Sliding-window counter: `hit` is true while the key is under its limit. */
export class RateWindow {
  private readonly hits = new Map<string, number[]>();
  constructor(private readonly limit: number, private readonly windowMs: number, private readonly now: () => number = Date.now) {}
  hit(key: string): boolean {
    if (this.hits.size > 5000) this.hits.clear();
    const cutoff = this.now() - this.windowMs;
    const list = (this.hits.get(key) ?? []).filter((t) => t > cutoff);
    if (list.length >= this.limit) { this.hits.set(key, list); return false; }
    list.push(this.now());
    this.hits.set(key, list);
    return true;
  }
}
