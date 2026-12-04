import { Body, CanActivate, Controller, HttpCode, Injectable, NotFoundException, Post, Req, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { SameOriginGuard } from '../common/same-origin.guard';
import { HospitalApplyService } from './hospital-apply.service';

/** First guard: with the switch off the endpoint does not exist (404), whatever else the request carries. */
@Injectable()
export class HospitalApplyEnabledGuard implements CanActivate {
  constructor(private readonly apply: HospitalApplyService) {}
  canActivate(): boolean {
    if (!this.apply.enabled()) throw new NotFoundException();
    return true;
  }
}

/** 병원 입점 신청서: public (the applicant has no account), same-origin only, never cached. */
@Controller('v1/hospital-apply')
@UseGuards(HospitalApplyEnabledGuard, SameOriginGuard)
@Throttle({ default: { limit: Number(process.env.HOSPITAL_APPLY_RATE_PER_MIN) || 10, ttl: 60_000 } })
export class HospitalApplyController {
  constructor(private readonly apply: HospitalApplyService) {}

  @Post()
  @HttpCode(200)
  submit(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    return this.apply.submit(body, req.ip || '');
  }
}
