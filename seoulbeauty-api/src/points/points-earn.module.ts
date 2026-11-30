import { Module } from '@nestjs/common';
import { PointsEarnService } from './points.earn.service';

/** The sign-up points only (no controller), so a module that creates members can use it without pulling in the points page. */
@Module({ providers: [PointsEarnService], exports: [PointsEarnService] })
export class PointsEarnModule {}
