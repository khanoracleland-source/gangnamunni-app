import { Inject, Injectable, Logger } from '@nestjs/common';
import { DB, Db } from '../db/db.module';
import { buildFunnel, FunnelRow, FunnelStats, PlatformKey, RANGES, RangeKey } from './signup-funnel.logic';

/** Part 2 of 3 (read): the statistics screen. Part 1 (write) lives in seoulbeauty-api, part 3 (retention) in signup-funnel.retention.service.ts. */
export interface FunnelResponse extends FunnelStats { range: RangeKey; platform: PlatformKey; available: boolean }

@Injectable()
export class SignupFunnelService {
  private readonly log = new Logger('SignupFunnel');
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Distinct visitors per step and platform since the start of the range (KST days). A table that is not installed yet -> available:false. */
  async stats(range: RangeKey, platform: PlatformKey): Promise<FunnelResponse> {
    let rows: FunnelRow[] = [];
    let available = true;
    try {
      const [r] = (await this.db.query(
        "SELECT step, platform, COUNT(DISTINCT visitor_id) AS visitors FROM gangnamunni_signup_funnel WHERE flow = 'signup' AND created_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY) GROUP BY step, platform",
        [RANGES[range]],
      )) as any;
      rows = (Array.isArray(r) ? r : []).map((x: any) => ({ step: Number(x.step), platform: String(x.platform), visitors: Number(x.visitors) }));
    } catch (e) {
      const err = e as { code?: string; errno?: number; message?: string };
      if (err?.code === 'ER_NO_SUCH_TABLE' || err?.errno === 1146 || err?.code === 'ER_TABLEACCESS_DENIED_ERROR' || err?.code === 'ER_COLUMNACCESS_DENIED_ERROR' || err?.errno === 1142 || err?.errno === 1143) {
        this.log.warn(`signup_funnel table missing or not granted: ${err.message}`);
        available = false;
      } else throw e;
    }
    return { ...buildFunnel(rows, platform), range, platform, available };
  }
}
