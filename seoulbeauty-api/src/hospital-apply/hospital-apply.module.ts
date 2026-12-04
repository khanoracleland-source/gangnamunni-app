import { Module } from '@nestjs/common';
import { HospitalApplyController, HospitalApplyEnabledGuard } from './hospital-apply.controller';
import { HospitalApplyService } from './hospital-apply.service';

@Module({ controllers: [HospitalApplyController], providers: [HospitalApplyService, HospitalApplyEnabledGuard] })
export class HospitalApplyModule {}
