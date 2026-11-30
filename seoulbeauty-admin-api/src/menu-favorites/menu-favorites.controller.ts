import { BadRequestException, Body, Controller, Get, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import { AdminGuard, CsrfGuard, MenuFavoritesEnabledGuard, ScopedAdminRequest } from '../admin-auth/admin.guard';
import { keyOf } from './menu-favorites.logic';
import { MenuFavoritesService } from './menu-favorites.service';

/** The admin's own starred pages. Guard order: switch (404) -> CSRF on the writing routes (403 csrf) -> signed in / role (401, 403). */
@Controller('v1/menu/favorites')
@UseGuards(MenuFavoritesEnabledGuard)
export class MenuFavoritesController {
  constructor(private readonly svc: MenuFavoritesService) {}

  @Get()
  @UseGuards(AdminGuard)
  list(@Req() req: ScopedAdminRequest) { return this.svc.list(req.admin.id); }

  /** Stars or un-stars one page of the signed-in admin. The admin id is the session's, the key must be a plain menu key. */
  @Post('toggle')
  @HttpCode(200)
  @UseGuards(CsrfGuard, AdminGuard)
  toggle(@Req() req: ScopedAdminRequest, @Body() b: unknown) {
    const key = keyOf(b && typeof b === 'object' ? (b as Record<string, unknown>).menuKey : undefined);
    if (key === null) throw new BadRequestException({ error: 'bad_menu_key' });
    return this.svc.toggle(req.admin.id, key);
  }
}
