import { Body, CanActivate, Controller, Get, HttpCode, Injectable, NotFoundException, Post, Req, Res, UseGuards, BadRequestException, ForbiddenException, HttpException, UnauthorizedException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AdminLoginService } from './admin-login.service';
import { AdminSessionService } from './admin-session.service';
import { CsrfGuard } from './admin.guard';
import { clearedCookie, loginOf, nestSessionsEnabled, passwordOf, sessionCookie, tokenFromCookie } from './nest-session';
import { NestSessionStore } from './nest-session.store';

/** The sign-in routes answer 404 as if they did not exist while ADMIN_NEST_SESSIONS is off. */
@Injectable()
export class NestSessionsEnabledGuard implements CanActivate {
  canActivate(): boolean {
    if (!nestSessionsEnabled()) throw new NotFoundException({ error: 'not_found' });
    return true;
  }
}

/**
 * Sign in and out of the panel with its own session. Guard order: sessions switch (404) -> for the writing routes the CSRF rule (403 csrf).
 * Sign-in answers: 400 invalid input, 401 wrong login or password (one answer for both), 403 the account's role is not served here,
 * 429 too many failed attempts (with Retry-After), 503 the database cannot be asked.
 */
@Controller('v1/auth')
@UseGuards(NestSessionsEnabledGuard)
export class AuthController {
  constructor(
    private readonly login: AdminLoginService,
    private readonly store: NestSessionStore,
    private readonly sessions: AdminSessionService,
  ) {}

  @Post('login')
  @UseGuards(CsrfGuard)
  @HttpCode(200)
  async signIn(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown) {
    const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    const login = loginOf(b.username);
    const password = passwordOf(b.password);
    if (login === null || password === null) throw new BadRequestException({ error: 'invalid' });
    const r = await this.login.login({ login, password, ip: req.ip || '', userAgent: String(req.headers['user-agent'] ?? '') });
    if (r.ok) {
      res.setHeader('Set-Cookie', sessionCookie(r.token, r.maxAgeSeconds));
      return { ok: true, admin: r.admin };
    }
    if (r.reason === 'blocked') {
      res.setHeader('Retry-After', String(r.retryAfter));
      throw new HttpException({ error: 'too_many', retryAfter: r.retryAfter }, 429);
    }
    if (r.reason === 'role') throw new ForbiddenException({ error: 'role_not_allowed' });
    throw new UnauthorizedException({ error: 'invalid_credentials' });
  }

  @Post('logout')
  @UseGuards(CsrfGuard)
  @HttpCode(200)
  async signOut(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = tokenFromCookie(req.headers.cookie);
    if (token) await this.store.revoke(token);
    res.setHeader('Set-Cookie', clearedCookie());
    return { ok: true };
  }

  /** Who is signed in (this panel's session, or in the transition the PHP one). */
  @Get('session')
  async session(@Req() req: Request) {
    const s = await this.sessions.fromCookie(req.headers.cookie);
    return s.loggedIn && s.admin ? { loggedIn: true, admin: s.admin } : { loggedIn: false, admin: null };
  }
}
