import { Body, Controller, HttpCode, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { SameOriginGuard } from '../common/same-origin.guard';
import { SignupFunnelService } from './signup-funnel.service';

/** Sign-up funnel log: same-origin only, always 204 (the page does not wait for it and ignores the answer). */
@Controller('v1/analytics')
export class SignupFunnelController {
  constructor(private readonly svc: SignupFunnelService) {}

  @Post('signup-funnel')
  @HttpCode(204)
  @UseGuards(SameOriginGuard)
  log(@Body() body: unknown, @Res({ passthrough: true }) res: Response): void {
    res.setHeader('Cache-Control', 'no-store');
    void this.svc.record(body); // not awaited on purpose; record() cannot reject
  }
}
