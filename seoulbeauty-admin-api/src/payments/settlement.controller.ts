import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AdminGuard, CsrfGuard, ScopedAdminRequest, SettlementEnabledGuard, SUPER_ADMIN_ROLE, SuperAdminRoleGuard } from '../admin-auth/admin.guard';
import { SettlementService } from './settlement.service';
import { SettlementTransfersService } from './settlement.transfers.service';

const scopeOfReq = (req: ScopedAdminRequest) => ({ scope: req.admin.scope, hospitalIds: req.admin.hospitalIds });
const actorOf = (req: ScopedAdminRequest) => ({ id: req.admin.id, name: String(req.admin.name || req.admin.username || '').trim() || `admin ${req.admin.id}` });

/**
 * Settlement (A held -> B pending settlement -> C transferred). Needs ADMIN_SETTLEMENT=1 (otherwise every route answers 404).
 * A super admin sees every hospital, a hospital account only its own. Recording or reversing a transfer: super admin only.
 * Guard order for writing: switch (404) -> CSRF (403 csrf) -> signed in (401) -> super admin (403).
 */
@Controller('v1/settlement')
export class SettlementController {
  constructor(private readonly settlement: SettlementService, private readonly transfers: SettlementTransfersService) {}

  /** B: per hospital paid, fee, net settlement, transferred and unsettled; `from`/`to` (both or none), `filter=balance|all`, `sort`, `dir`. */
  @Get('pending')
  @UseGuards(SettlementEnabledGuard, AdminGuard)
  pending(@Req() req: ScopedAdminRequest, @Query() query: Record<string, unknown>) {
    return this.settlement.pending(scopeOfReq(req), query);
  }

  /** The three boxes: A held now, B still due, C transferred in all. A 404 here (switch off) is how the page learns settlement is off. */
  @Get('overview')
  @UseGuards(SettlementEnabledGuard, AdminGuard)
  overview(@Req() req: ScopedAdminRequest) {
    return this.settlement.overview(scopeOfReq(req));
  }

  /** A: payments waiting for the nightly move; `hospital_id`, `sort=treatment_time|paid_at|amount|hospital`, `dir`, `page`. The answer also lists the hospitals that hold money. */
  @Get('held')
  @UseGuards(SettlementEnabledGuard, AdminGuard)
  held(@Req() req: ScopedAdminRequest, @Query() query: Record<string, unknown>) {
    return this.settlement.held(scopeOfReq(req), query);
  }

  /** C: hospitals that were transferred money; `from`/`to` (both or none), `hospital_id`, `sort=total|name|last`, `dir`. Only hospitals with a transfer are listed. */
  @Get('transferred')
  @UseGuards(SettlementEnabledGuard, AdminGuard)
  transferred(@Req() req: ScopedAdminRequest, @Query() query: Record<string, unknown>) {
    return this.settlement.transferred(scopeOfReq(req), query);
  }

  /** The ledger of transfers and reversals, newest first; `hospital_id`, `from`/`to`, `page`. */
  @Get('transfers')
  @UseGuards(SettlementEnabledGuard, AdminGuard)
  entries(@Req() req: ScopedAdminRequest, @Query() query: Record<string, unknown>) {
    return this.settlement.entries(scopeOfReq(req), req.admin.role === SUPER_ADMIN_ROLE, query);
  }

  /** B -> C: records a transfer to a hospital's account (after sending it in Inicis). */
  @Post('transfers')
  @HttpCode(200)
  @UseGuards(SettlementEnabledGuard, CsrfGuard, AdminGuard, SuperAdminRoleGuard)
  record(@Req() req: ScopedAdminRequest, @Body() body: unknown) {
    return this.transfers.record(actorOf(req), body);
  }

  /** Undoes a recorded transfer with a reversal row (the transfer stays in the history). */
  @Post('transfers/:id/reverse')
  @HttpCode(200)
  @UseGuards(SettlementEnabledGuard, CsrfGuard, AdminGuard, SuperAdminRoleGuard)
  reverse(@Req() req: ScopedAdminRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.transfers.reverse(actorOf(req), id, body);
  }
}
