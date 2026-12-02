import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { SuperAdminGuard } from '../admin-auth/admin.guard';
import { platformOf, rangeOf } from './signup-funnel.logic';
import { SignupFunnelService } from './signup-funnel.service';

@Controller('v1/signup-funnel')
@UseGuards(SuperAdminGuard)
export class SignupFunnelController {
  constructor(private readonly svc: SignupFunnelService) {}

  /** Visitors per sign-up step. ?range=today|7d|30d (default 7d) &platform=all|web|app (default all). Read-only. */
  @Get()
  stats(@Query('range') range?: string, @Query('platform') platform?: string) {
    return this.svc.stats(rangeOf(range), platformOf(platform));
  }
}
