import { BadRequestException, ConflictException, HttpException, Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { DB, Db } from '../db/db.module';
import { RateWindow } from '../password-lost/password-lost.logic';
import {
  appliedBy, cleanIp, duplicateQuery, DUPLICATE_ERROR, insertQuery, isBot, MAX_PER_IP, parseApplication, Query, RATE_ERROR, recentByIpQuery, SYSTEM_ERROR,
} from './hospital-apply.logic';

export interface ApplyResult {
  success: true;
  /** What the "received" screen repeats; null when nothing was stored (the hidden field was filled). */
  summary: { hospitalName: string; department: string; sido: string; manager: string; phone: string } | null;
}

/**
 * The public hospital application form (병원 입점 신청서): one row in gangnamunni_hospitals with status 'pending',
 * which the admin's hospital list shows as waiting for approval. Off unless HOSPITAL_APPLY_ENABLED=1.
 */
@Injectable()
export class HospitalApplyService {
  private readonly log = new Logger('HospitalApply');
  /** Complete forms per address, stored or not: keeps the e-mail check from being used to probe addresses. */
  private readonly attempts = new RateWindow(10, 600_000);

  constructor(@Inject(DB) private readonly db: Db) {}

  enabled(): boolean { return process.env.HOSPITAL_APPLY_ENABLED === '1'; }

  private async rows(q: Query): Promise<Record<string, unknown>[]> {
    const [rows] = (await this.db.query(q.sql, q.values)) as unknown as [Record<string, unknown>[]];
    return Array.isArray(rows) ? rows : [];
  }

  async submit(body: unknown, rawIp: string): Promise<ApplyResult> {
    // A script that filled the hidden field is told it worked; nothing is stored.
    if (isBot(body)) return { success: true, summary: null };
    const parsed = parseApplication(body);
    if (!parsed.ok) throw new BadRequestException({ success: false, field: parsed.field, message: parsed.message });
    const a = parsed.value;
    const ip = cleanIp(rawIp);
    if (!this.attempts.hit(ip).allowed) throw new HttpException({ success: false, message: RATE_ERROR }, 429);
    try {
      if (Number((await this.rows(recentByIpQuery(ip)))[0]?.n ?? 0) >= MAX_PER_IP) throw new HttpException({ success: false, message: RATE_ERROR }, 429);
      const duplicate = DUPLICATE_ERROR[String((await this.rows(duplicateQuery(a.email)))[0]?.status ?? '')];
      if (duplicate) throw new ConflictException({ success: false, field: 'email', message: duplicate });
      const q = insertQuery(a, appliedBy(ip));
      await this.db.query(q.sql, q.values);
    } catch (err) {
      if (err instanceof HttpException) throw err;
      // the driver's code only: its message can quote what the applicant typed
      this.log.error(`application not stored: ${String((err as { code?: unknown })?.code ?? 'error')}`);
      throw new ServiceUnavailableException({ success: false, message: SYSTEM_ERROR });
    }
    return { success: true, summary: { hospitalName: a.hospitalName, department: a.department, sido: a.sido, manager: a.manager, phone: a.phone } };
  }
}
