import { Global, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { AdminLoginService } from './admin-login.service';
import { AdminMailService } from './admin-mail.service';
import { AdminResetService } from './admin-reset.service';
import { AdminSessionService } from './admin-session.service';
import { ResetController, ResetEnabledGuard } from './reset.controller';
import { AuthController, NestSessionsEnabledGuard } from './auth.controller';
import { NestSessionStore } from './nest-session.store';
import { AdminGuard, AdminPanelGuard, AdminsAccessGuard, AdminsEnabledGuard, AdminsWriteEnabledGuard, CsrfGuard, HospitalsDeleteEnabledGuard, HospitalsEnabledGuard, HospitalsReviewEnabledGuard, HospitalsWriteEnabledGuard, SuperAdminGuard, SuperAdminRoleGuard } from './admin.guard';
import { V1ExceptionFilter } from './v1-exception.filter';

@Global()
@Module({
  controllers: [AuthController, ResetController],
  providers: [NestSessionStore, AdminLoginService, NestSessionsEnabledGuard, AdminMailService, AdminResetService, ResetEnabledGuard, AdminSessionService, SuperAdminGuard, AdminGuard, AdminsAccessGuard, AdminsEnabledGuard, AdminsWriteEnabledGuard, HospitalsDeleteEnabledGuard, HospitalsEnabledGuard, HospitalsReviewEnabledGuard, HospitalsWriteEnabledGuard, CsrfGuard, SuperAdminRoleGuard, { provide: APP_GUARD, useClass: AdminPanelGuard }, { provide: APP_FILTER, useClass: V1ExceptionFilter }],
  exports: [AdminMailService, NestSessionStore, AdminSessionService, SuperAdminGuard, AdminGuard, AdminsAccessGuard, AdminsEnabledGuard, AdminsWriteEnabledGuard, HospitalsDeleteEnabledGuard, HospitalsEnabledGuard, HospitalsReviewEnabledGuard, HospitalsWriteEnabledGuard, CsrfGuard, SuperAdminRoleGuard],
})
export class AdminAuthModule {}
