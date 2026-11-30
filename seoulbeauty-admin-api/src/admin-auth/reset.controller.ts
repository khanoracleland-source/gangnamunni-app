import { BadRequestException, CanActivate, Body, Controller, HttpCode, Injectable, NotFoundException, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { AdminResetService } from './admin-reset.service';
import { codeOf, resetEnabled, ticketOf } from './admin-reset.logic';
import { CsrfGuard } from './admin.guard';
import { loginOf, nestSessionsEnabled, passwordOf } from './nest-session';

/** The reset routes answer 404 as if they did not exist unless ADMIN_NEST_SESSIONS=1 and ADMIN_NEST_RESET=1. */
@Injectable()
export class ResetEnabledGuard implements CanActivate {
  canActivate(): boolean {
    if (!nestSessionsEnabled() || !resetEnabled()) throw new NotFoundException({ error: 'not_found' });
    return true;
  }
}

const bodyOf = (b: unknown): Record<string, unknown> => (b && typeof b === 'object' ? (b as Record<string, unknown>) : {});

/**
 * Forgotten password. Guard order: switches (404) -> CSRF (403). Answers: 200 {ok:true} (request: always, whether or not the account exists),
 * 400 invalid / invalid_code / invalid_ticket / invalid_password, 429 too_many, 503 reset_unavailable (mail or database cannot be reached).
 */
@Controller('v1/auth/reset')
@UseGuards(ResetEnabledGuard, CsrfGuard)
export class ResetController {
  constructor(private readonly reset: AdminResetService) {}

  @Post('request')
  @HttpCode(200)
  async request(@Req() req: Request, @Body() body: unknown) {
    const login = loginOf(bodyOf(body).username);
    if (login === null) throw new BadRequestException({ error: 'invalid' });
    await this.reset.request(login, req.ip || '');
    return { ok: true };
  }

  @Post('verify')
  @HttpCode(200)
  async verify(@Req() req: Request, @Body() body: unknown) {
    const b = bodyOf(body);
    const login = loginOf(b.username);
    const code = codeOf(b.code);
    if (login === null || code === null) throw new BadRequestException({ error: 'invalid_code' });
    return { ok: true, ticket: await this.reset.verify(login, code, req.ip || '') };
  }

  @Post('confirm')
  @HttpCode(200)
  async confirm(@Req() req: Request, @Body() body: unknown) {
    const b = bodyOf(body);
    const ticket = ticketOf(b.ticket);
    const password = passwordOf(b.password);
    if (ticket === null) throw new BadRequestException({ error: 'invalid_ticket' });
    if (password === null) throw new BadRequestException({ error: 'invalid_password' });
    await this.reset.confirm(ticket, password, req.ip || '');
    return { ok: true };
  }
}
