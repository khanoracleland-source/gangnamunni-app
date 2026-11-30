import { createHash, randomBytes } from 'node:crypto';

/** The admin panel's own session: the cookie, the lifetimes and the login limiter. Pure; the database part is NestSessionStore. */
export const SESSION_COOKIE = 'sb_admin_sid';
/** Read per request; anything but the exact value "1" is off. */
export const nestSessionsEnabled = (): boolean => process.env.ADMIN_NEST_SESSIONS === '1';

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const envNumber = (name: string, fallback: number): number => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};
/** Seconds a session may stay unused (default 24 hours). */
export const idleSeconds = (): number => Math.round(clamp(envNumber('ADMIN_SESSION_IDLE_HOURS', 24), 1, 24 * 30) * 3600);
/** Seconds a session lives at most, however busy it is (default 30 days). */
export const absoluteSeconds = (): number => Math.round(clamp(envNumber('ADMIN_SESSION_ABSOLUTE_DAYS', 30), 1, 90) * 86400);

/** 256 random bits, URL-safe. Only its SHA-256 is stored. */
export const newToken = (): string => randomBytes(32).toString('base64url');
export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
export const looksLikeToken = (s: string): boolean => TOKEN_RE.test(s);

/** The session token of a Cookie header, or null when it is absent or not shaped like one. */
export function tokenFromCookie(header: string | undefined): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() !== SESSION_COOKIE) continue;
    const v = part.slice(i + 1).trim();
    return looksLikeToken(v) ? v : null;
  }
  return null;
}

/** HTTPS is the default; ADMIN_COOKIE_SECURE=0 is for a plain-HTTP development setup only. */
const secureFlag = (): string => (process.env.ADMIN_COOKIE_SECURE === '0' ? '' : '; Secure');
export const sessionCookie = (token: string, maxAgeSeconds: number): string =>
  `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}${secureFlag()}`;
export const clearedCookie = (): string => `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureFlag()}`;

/** The login as typed: trimmed, and kept short; an empty or oversized value is refused. */
export function loginOf(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s !== '' && [...s].length <= 100 ? s : null;
}
/** bcrypt looks at the first 72 bytes only; a longer password is refused instead of silently cut. */
export function passwordOf(v: unknown): string | null {
  if (typeof v !== 'string' || v === '') return null;
  return Buffer.byteLength(v, 'utf8') <= 72 ? v : null;
}

/** Failed logins per window: by login (5) and by address (30). */
export const LIMIT_PER_LOGIN = 5;
export const LIMIT_PER_IP = 30;
export const LIMIT_WINDOW_MS = 15 * 60 * 1000;

/**
 * Counts failed logins in memory (a restart forgets them, which only ever lets someone try again sooner).
 * `blocked` answers the seconds to wait, 0 when the login may be tried.
 */
export class LoginLimiter {
  private readonly fails = new Map<string, number[]>();
  constructor(private readonly now: () => number = Date.now) {}

  private recent(key: string): number[] {
    const cutoff = this.now() - LIMIT_WINDOW_MS;
    const list = (this.fails.get(key) ?? []).filter((t) => t > cutoff);
    if (list.length) this.fails.set(key, list);
    else this.fails.delete(key);
    return list;
  }
  private wait(list: number[], limit: number): number {
    if (list.length < limit) return 0;
    return Math.max(1, Math.ceil((list[list.length - limit] + LIMIT_WINDOW_MS - this.now()) / 1000));
  }
  blocked(ip: string, login: string): number {
    return Math.max(this.wait(this.recent(`l:${login.toLowerCase()}`), LIMIT_PER_LOGIN), this.wait(this.recent(`i:${ip}`), LIMIT_PER_IP));
  }
  failed(ip: string, login: string): void {
    if (this.fails.size > 5000) this.fails.clear();
    for (const key of [`l:${login.toLowerCase()}`, `i:${ip}`]) this.fails.set(key, [...this.recent(key), this.now()]);
  }
  succeeded(login: string): void {
    this.fails.delete(`l:${login.toLowerCase()}`);
  }
}
