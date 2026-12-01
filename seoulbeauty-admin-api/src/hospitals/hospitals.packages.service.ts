import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { hospitalsPackagesWriteEnabled } from '../admin-auth/admin.guard';
import { DB, Db } from '../db/db.module';
import { canSee, num, Query, Scope, seesNothing } from './hospitals.logic';
import {
  availableTreatmentsQuery, buildAvailableTreatments, buildPackages, buildPackageStats, buildPriceBook, canManagePackages, optionRowsQuery, packageItemsQuery, packagesQuery,
  packageStatsQuery, PackagesView,
} from './hospitals.packages.logic';
import { hospitalExistsQuery, isMissingObject } from './hospitals.treatments.logic';

type Row = Record<string, unknown>;

export interface Actor {
  id: number;
  role: string;
}

/** Treatment packages of one hospital. Reads use the read-only pool and nothing else. */
@Injectable()
export class HospitalsPackagesService {
  private readonly log = new Logger('HospitalsPackages');

  constructor(@Inject(DB) private readonly ro: Db) {}

  private async run(q: Query): Promise<Row[]> {
    const [rows] = (await this.ro.query(q.sql, q.values)) as any;
    return Array.isArray(rows) ? rows : [];
  }

  /** A table or column that is missing (or not readable) leaves that part empty instead of failing the page. */
  private async optional(q: Query, what: string): Promise<Row[]> {
    try {
      return await this.run(q);
    } catch (e) {
      if (!isMissingObject(e)) throw e;
      this.log.warn(`${what} unavailable: ${(e as { code?: string; message?: string })?.code || (e as Error)?.message}`);
      return [];
    }
  }

  /** Items with the picked options; when the price_option_key column is not there yet the items are read without it (the cheapest option counts). */
  private async items(hospitalId: number, packageIds: number[]): Promise<Row[]> {
    try {
      return await this.run(packageItemsQuery(hospitalId, packageIds, true));
    } catch (e) {
      if (!isMissingObject(e)) throw e;
      this.log.warn(`package items with picked options unavailable: ${(e as { code?: string; message?: string })?.code || (e as Error)?.message}`);
      return this.optional(packageItemsQuery(hospitalId, packageIds, false), 'package items');
    }
  }

  /** A hospital inside the scope (a hospital role sees only its own; any other id: 404). */
  private async visible(scope: Scope, id: number): Promise<boolean> {
    if (id <= 0 || seesNothing(scope) || !canSee(scope, id)) return false;
    return (await this.run(hospitalExistsQuery(id, false))).length > 0;
  }

  async list(scope: Scope, actor: Actor, hospitalId: number): Promise<PackagesView> {
    if (!(await this.visible(scope, hospitalId))) throw new NotFoundException({ error: 'not_found' });
    const canManage = canManagePackages(actor.role);
    const packageRows = await this.optional(packagesQuery(hospitalId), 'packages');
    const itemRows = packageRows.length > 0 ? await this.items(hospitalId, packageRows.map((r) => num(r.id))) : [];
    const stats = packageRows.length > 0 ? buildPackageStats((await this.optional(packageStatsQuery(hospitalId), 'package stats'))[0]) : buildPackageStats(null);
    // prices of the treatments in the packages; everything the hospital can price when the actor may build packages
    const treatmentIds = canManage ? null : [...new Set(itemRows.map((r) => num(r.treatment_id)))];
    const book = buildPriceBook(await this.optional(optionRowsQuery(hospitalId, treatmentIds), 'treatment prices'));
    const items = buildPackages(packageRows, itemRows, book);
    const available = canManage ? buildAvailableTreatments(await this.optional(availableTreatmentsQuery(hospitalId), 'treatments'), book) : [];
    return { items, count: items.length, stats, available, canManage, writeEnabled: hospitalsPackagesWriteEnabled() };
  }
}
