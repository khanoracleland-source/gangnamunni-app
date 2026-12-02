import { Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { DB_RW, RwDbProvider } from '../db/db.module';

/** Part 3 of 3 (retention): removes raw funnel rows older than `days` (at least 7). Uses the writing pool, run by `npm run signup-funnel-cleanup`. */
@Injectable()
export class SignupFunnelRetentionService {
  constructor(@Inject(DB_RW) private readonly rw: RwDbProvider) {}

  async cleanup(days = 90, dry = false): Promise<{ rows: number }> {
    const pool = this.rw.get();
    if (!pool) throw new ServiceUnavailableException({ error: 'write_unavailable' });
    const keep = Math.max(7, Math.floor(days) || 90);
    if (dry) {
      const [r] = (await pool.query('SELECT COUNT(*) AS n FROM gangnamunni_signup_funnel WHERE created_at < DATE_SUB(NOW(), INTERVAL ? DAY)', [keep])) as any;
      return { rows: Number(r?.[0]?.n ?? 0) };
    }
    let total = 0;
    for (let i = 0; i < 200; i++) {
      const [res] = (await pool.query('DELETE FROM gangnamunni_signup_funnel WHERE created_at < DATE_SUB(NOW(), INTERVAL ? DAY) LIMIT 5000', [keep])) as any;
      const n = Number(res?.affectedRows ?? 0) || 0;
      total += n;
      if (n < 5000) break;
    }
    return { rows: total };
  }
}
