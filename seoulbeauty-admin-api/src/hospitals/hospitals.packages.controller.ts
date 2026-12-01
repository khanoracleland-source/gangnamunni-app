import { Controller, Get, Param, Req, UseGuards } from '@nestjs/common';
import { AdminGuard, HospitalsPackagesEnabledGuard, ScopedAdminRequest } from '../admin-auth/admin.guard';
import { parseHospitalId, Scope } from './hospitals.logic';
import { HospitalsPackagesService } from './hospitals.packages.service';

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
