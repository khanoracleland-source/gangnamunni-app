import { Body, Controller, Get, HttpCode, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AdminRequest, CsrfGuard, PointsEnabledGuard, PointsWriteEnabledGuard, SuperAdminGuard } from '../admin-auth/admin.guard';
import { pagingOf } from './points.logic';
import { PointsService } from './points.service';

const actorOf = (req: AdminRequest) => ({ id: req.admin.id, username: req.admin.username, role: req.admin.role, ip: req.ip || '' });
const first = (v: unknown): string => (Array.isArray(v) ? String(v[0] ?? '') : typeof v === 'string' ? v : '');

/** Points page, read side. Guard order: points switch (404) -> signed in / role (401, 403). Super admin only. */
@Controller('v1/points')
@UseGuards(PointsEnabledGuard, SuperAdminGuard)
export class PointsController {
  constructor(private readonly points: PointsService) {}

  @Get('settings')
  settings() { return this.points.settings(); }

  @Get('ledger')
  ledger(@Query() q: Record<string, unknown>) { return this.points.ledger(pagingOf(q)); }

  @Get('top')
  top() { return this.points.top(); }

  @Get('members')
  members(@Query() q: Record<string, unknown>) { return this.points.pickMembers(first(q.q).slice(0, 64)); }

  @Get('grants')
  grants(@Query() q: Record<string, unknown>) { return this.points.grants(pagingOf(q), first(q.member).slice(0, 64)); }
}

/** Points page, write side. Guard order: write switch (404) -> CSRF (403 csrf) -> signed in / role (401, 403). Super admin only. */
@Controller('v1/points')
@UseGuards(PointsWriteEnabledGuard, CsrfGuard, SuperAdminGuard)
export class PointsWriteController {
  constructor(private readonly points: PointsService) {}

  @Post('settings')
  @HttpCode(200)
  saveSettings(@Req() req: AdminRequest, @Body() body: unknown) { return this.points.saveSettings(actorOf(req), body); }

  @Post('settings/v2')
  @HttpCode(200)
  saveV2(@Req() req: AdminRequest, @Body() body: unknown) { return this.points.saveV2(actorOf(req), body); }

  @Post('grant')
  @HttpCode(200)
  grant(@Req() req: AdminRequest, @Body() body: unknown) { return this.points.grant(actorOf(req), body); }
}
