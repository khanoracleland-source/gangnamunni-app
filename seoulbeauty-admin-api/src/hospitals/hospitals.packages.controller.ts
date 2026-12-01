import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { AdminGuard, CsrfGuard, HospitalsPackagesEnabledGuard, HospitalsPackagesWriteEnabledGuard, ScopedAdminRequest } from '../admin-auth/admin.guard';
import { parseHospitalId, Scope } from './hospitals.logic';
import { HospitalsPackagesService } from './hospitals.packages.service';
import { HospitalsPackagesWriteService } from './hospitals.packages.write.service';

const scopeOfRequest = (req: ScopedAdminRequest): Scope => ({ scope: req.admin.scope, hospitalIds: req.admin.hospitalIds });
const actorOf = (req: ScopedAdminRequest) => ({ id: req.admin.id, role: req.admin.role });

/** Treatment packages of one hospital; a hospital role sees only its own (any other id: 404). Reads nothing but the database. */
@Controller('v1/hospitals')
@UseGuards(HospitalsPackagesEnabledGuard, AdminGuard)
export class HospitalsPackagesReadController {
  constructor(private readonly packages: HospitalsPackagesService) {}

  @Get(':id/packages')
  list(@Req() req: ScopedAdminRequest, @Param('id') rawId: string) {
    return this.packages.list(scopeOfRequest(req), actorOf(req), parseHospitalId(rawId));
  }
}

/**
 * Creating, changing and deleting packages.
 * Guard order: packages write switch (404) -> CSRF (403 csrf) -> signed in / role (401, 403); then hospital scope (404), the management rule (403 forbidden_packages) and the body (400).
 */
@Controller('v1/hospitals')
@UseGuards(HospitalsPackagesWriteEnabledGuard, CsrfGuard, AdminGuard)
export class HospitalsPackagesWriteController {
  constructor(private readonly packages: HospitalsPackagesWriteService) {}

  @Post(':id/packages')
  @HttpCode(200)
  create(@Req() req: ScopedAdminRequest, @Param('id') rawId: string, @Body() body: unknown) {
    return this.packages.create(scopeOfRequest(req), actorOf(req), parseHospitalId(rawId), body);
  }

  @Patch(':id/packages/:packageId')
  update(@Req() req: ScopedAdminRequest, @Param('id') rawId: string, @Param('packageId') rawPackage: string, @Body() body: unknown) {
    return this.packages.update(scopeOfRequest(req), actorOf(req), parseHospitalId(rawId), parseHospitalId(rawPackage), body);
  }

  @Delete(':id/packages/:packageId')
  @HttpCode(200)
  remove(@Req() req: ScopedAdminRequest, @Param('id') rawId: string, @Param('packageId') rawPackage: string) {
    return this.packages.remove(scopeOfRequest(req), actorOf(req), parseHospitalId(rawId), parseHospitalId(rawPackage));
  }
}
