import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { AdminGuard, MenuFavoritesEnabledGuard, ScopedAdminRequest } from '../admin-auth/admin.guard';
import { MenuFavoritesService } from './menu-favorites.service';

/** The admin's own starred pages. Guard order: switch (404) -> CSRF on the writing routes (403 csrf) -> signed in / role (401, 403). */
@Controller('v1/menu/favorites')
@UseGuards(MenuFavoritesEnabledGuard)
export class MenuFavoritesController {
  constructor(private readonly svc: MenuFavoritesService) {}

  @Get()
  @UseGuards(AdminGuard)
  list(@Req() req: ScopedAdminRequest) { return this.svc.list(req.admin.id); }
}
