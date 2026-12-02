import { Module } from '@nestjs/common';
import { SignupFunnelController } from './signup-funnel.controller';
import { SignupFunnelRetentionService } from './signup-funnel.retention.service';
import { SignupFunnelService } from './signup-funnel.service';

@Module({ controllers: [SignupFunnelController], providers: [SignupFunnelService, SignupFunnelRetentionService], exports: [SignupFunnelRetentionService] })
export class SignupFunnelModule {}
