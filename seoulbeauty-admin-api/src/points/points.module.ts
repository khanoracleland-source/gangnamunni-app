import { Module } from '@nestjs/common';
import { PointsController, PointsWriteController } from './points.controller';
import { PointsAwardService } from './points.award.service';
import { PointsService } from './points.service';

@Module({ controllers: [PointsController, PointsWriteController], providers: [PointsService, PointsAwardService], exports: [PointsAwardService] })
export class PointsModule {}
