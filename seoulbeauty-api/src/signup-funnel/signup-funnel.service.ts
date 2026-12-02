import { Inject, Injectable, Logger } from '@nestjs/common';
import { DB, Db } from '../db/db.module';
import { GlobalLimiter, parseFunnelEvent, VisitorLimiter } from './signup-funnel.logic';

/**
 * Records one funnel step. It is a log: it never throws and never blocks the sign-up, a failed insert is only warned about.
 * Off unless SIGNUP_FUNNEL_ENABLED=1.
 */
@Injectable()
export class SignupFunnelService {
  private readonly log = new Logger('SignupFunnel');
  private readonly limiter = new VisitorLimiter();
  private readonly global = new GlobalLimiter(Number(process.env.SIGNUP_FUNNEL_MAX_PER_MIN) || 600);
  private lastWarn = 0;

  constructor(@Inject(DB) private readonly db: Db) {}

  enabled(): boolean { return process.env.SIGNUP_FUNNEL_ENABLED === '1'; }

  async record(body: unknown): Promise<void> {
    try {
      if (!this.enabled()) return;
      const e = parseFunnelEvent(body);
      if (!e || !this.limiter.allow(e.visitorId) || !this.global.allow()) return;
      await this.db.query('INSERT INTO gangnamunni_signup_funnel (flow, visitor_id, step, method, platform) VALUES (?, ?, ?, ?, ?)', ['signup', e.visitorId, e.step, e.method, e.platform]);
    } catch (err) {
      const now = Date.now();
      if (now - this.lastWarn > 60_000) { this.lastWarn = now; this.log.warn(`funnel insert failed: ${(err as Error)?.message}`); }
    }
  }
}
