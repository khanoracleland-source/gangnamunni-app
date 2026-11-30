import { Module } from '@nestjs/common';
import { PointsController, PointsWriteController } from './points.controller';
import { PointsService } from './points.service';

@Module({ controllers: [PointsController, PointsWriteController], providers: [PointsService] })
export class PointsModule {}
