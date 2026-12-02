/** Sign-up funnel (email sign-up page). The number is what the admin statistics screen counts. */
export const SIGNUP_STEPS = {
  page_enter: 1, // the sign-up page was opened
  code_send: 2, // a valid e-mail was entered and 인증하기 was pressed
  code_entered: 3, // the 6-digit code was typed (the server checks it only together with the password, at the last step)
  submit_click: 4, // the form is complete and 가입하기 was pressed (the terms sheet opens)
  account_created: 5, // the terms were accepted and the account was created
} as const;
export type SignupStepKey = keyof typeof SIGNUP_STEPS;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PLATFORMS = ['app', 'web'] as const;

export interface FunnelEvent { step: number; visitorId: string; method: 'email'; platform: (typeof PLATFORMS)[number] }

/** Whitelist parse: anything unexpected is dropped (null), never stored. */
export function parseFunnelEvent(body: unknown): FunnelEvent | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  const key = typeof b.step === 'string' && Object.prototype.hasOwnProperty.call(SIGNUP_STEPS, b.step) ? (b.step as SignupStepKey) : null;
  const visitorId = typeof b.visitorId === 'string' && UUID_RE.test(b.visitorId) ? b.visitorId.toLowerCase() : null;
  if (!key || !visitorId) return null;
  const platform = PLATFORMS.find((p) => p === b.platform) ?? 'web';
  return { step: SIGNUP_STEPS[key], visitorId, method: 'email', platform };
}

/** At most `max` events per visitor per window (in-memory, per process); never more than `maxVisitors` ids are tracked at once. */
export class VisitorLimiter {
  private readonly hits = new Map<string, { n: number; reset: number }>();
  constructor(private readonly max = 40, private readonly windowMs = 3_600_000, private readonly maxVisitors = 20_000) {}
  allow(visitorId: string, now = Date.now()): boolean {
    if (this.hits.size >= this.maxVisitors) for (const [k, v] of this.hits) if (v.reset <= now) this.hits.delete(k);
    const h = this.hits.get(visitorId);
    if (!h || h.reset <= now) {
      if (!h && this.hits.size >= this.maxVisitors) return false; // table full of live ids: a flood of fresh ids is dropped, not stored
      this.hits.set(visitorId, { n: 1, reset: now + this.windowMs });
      return true;
    }
    h.n += 1;
    return h.n <= this.max;
  }
}

/** Whole-process cap on stored events per minute, whatever the ids (a flood of fresh random ids cannot grow the table without bound). */
export class GlobalLimiter {
  private n = 0;
  private reset = 0;
  constructor(private readonly perMinute = 600) {}
  allow(now = Date.now()): boolean {
    if (now >= this.reset) { this.n = 0; this.reset = now + 60_000; }
    this.n += 1;
    return this.n <= this.perMinute;
  }
}
