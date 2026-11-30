import { Module } from '@nestjs/common';
import { MenuFavoritesController } from './menu-favorites.controller';
import { MenuFavoritesService } from './menu-favorites.service';

@Module({ controllers: [MenuFavoritesController], providers: [MenuFavoritesService] })
export class MenuFavoritesModule {}
