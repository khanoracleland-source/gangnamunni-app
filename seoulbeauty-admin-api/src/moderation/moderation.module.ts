import { Module } from '@nestjs/common';
import { PointsModule } from '../points/points.module';
import { ModerationController } from './moderation.controller';
import { ModerationService } from './moderation.service';

@Module({ imports: [PointsModule], controllers: [ModerationController], providers: [ModerationService] })
export class ModerationModule {}
