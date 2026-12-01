import { BadRequestException, ForbiddenException, Inject, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { DB, Db, DB_RW, RwDb, RwDbProvider } from '../db/db.module';
import { lockHospitalQuery } from './hospitals.images.logic';
import { canSee, num, Query, Scope, seesNothing, str } from './hospitals.logic';
import {
  buildPriceBook, canManagePackages, inactiveMasterQuery, deletePackageItemsQuery, deletePackageQuery, insertPackageItemQuery, insertPackageQuery, lockPackageQuery, optionRowsQuery, packagePriceProblem,
  PackageInput, PackagePatch, PackagesView, PackageTreatmentInput, packageTreatmentsQuery, parseCreateBody, parsePatchBody, priceSelection, resolveOption, setPackageActiveQuery,
  updatePackageQuery,
} from './hospitals.packages.logic';
import { HospitalsPackagesService } from './hospitals.packages.service';
import { hospitalExistsQuery } from './hospitals.treatments.logic';
import { rethrowIfWriteUnavailable } from './hospitals.upload.shared';

type Row = Record<string, unknown>;
type Run = (q: Query) => Promise<Row[]>;
type Exec = (q: Query) => Promise<{ affectedRows?: number; insertId?: number }>;

export interface Actor {
  id: number;
  role: string;
}

const columnMissing = (e: unknown): boolean => (e as { errno?: number })?.errno === 1054 || (e as { code?: string })?.code === 'ER_BAD_FIELD_ERROR';

/**
 * Creating, changing and deleting the packages of a hospital. Every write is one transaction of the write pool that first locks the hospital row
 * (two package writes of one hospital never run side by side); the total of a package is always worked out here from the hospital's current prices.
 * The answer is the package list, re-read from the read-only pool.
 */
@Injectable()
export class HospitalsPackagesWriteService {
  private readonly log = new Logger('HospitalsPackagesWrite');

  constructor(
    @Inject(DB) private readonly ro: Db,
    @Inject(DB_RW) private readonly rw: RwDbProvider,
    private readonly reads: HospitalsPackagesService,
  ) {}

  /** The hospital is inside the scope and approved (404; a pending / rejected application is never edited here), the actor may manage packages (403). */
  private async allowWrite(scope: Scope, actor: Actor, hospitalId: number): Promise<void> {
    let visible = false;
    if (hospitalId > 0 && !seesNothing(scope) && canSee(scope, hospitalId)) {
      const q = hospitalExistsQuery(hospitalId, true);
      const [rows] = (await this.ro.query(q.sql, q.values)) as any;
      visible = Array.isArray(rows) && rows.length > 0;
    }
    if (!visible) throw new NotFoundException({ error: 'not_found' });
    if (!canManagePackages(actor.role)) throw new ForbiddenException({ error: 'forbidden_packages' });
  }

  private pool(): RwDb {
    const pool = this.rw.get();
    if (!pool) {
      this.log.warn('write pool not configured (DB_RW_USER is empty)');
      throw new ServiceUnavailableException({ error: 'write_unavailable' });
    }
    return pool;
  }

  /** One transaction of the write pool with the hospital row locked: commit when `fn` returns, full rollback when it throws. */
  private async tx<T>(hospitalId: number, fn: (run: Run, exec: Exec) => Promise<T>): Promise<T> {
    const pool = this.pool();
    let conn;
    try {
      conn = await pool.getConnection();
    } catch (e) {
      rethrowIfWriteUnavailable(e, this.log);
      throw e;
    }
    try {
      await conn.beginTransaction();
      const run: Run = async (q) => {
        const [rows] = (await conn.query(q.sql, q.values)) as any;
        return Array.isArray(rows) ? rows : [];
      };
      const exec: Exec = async (q) => ((await conn.query(q.sql, q.values)) as any)[0] ?? {};
      if ((await run(lockHospitalQuery(hospitalId))).length === 0) throw new NotFoundException({ error: 'not_found' });
      const out = await fn(run, exec);
      await conn.commit();
      return out;
    } catch (e) {
      await conn.rollback().catch(() => undefined);
      rethrowIfWriteUnavailable(e, this.log);
      throw e;
    } finally {
      conn.release();
    }
  }

  /** The prices of the chosen treatments as the hospital has them now; a problem becomes a 400 (nothing has been written yet). */
  private async checkedTotal(run: Run, hospitalId: number, treatments: PackageTreatmentInput[], price: number): Promise<number> {
    const book = buildPriceBook(await run(optionRowsQuery(hospitalId, treatments.map((t) => t.treatmentId))));
    const { total, problem } = priceSelection(treatments, book);
    if (problem) throw new BadRequestException({ error: problem });
    if (packagePriceProblem(total, price)) throw new BadRequestException({ error: 'price_above_total', total });
    return total;
  }

  /** Treatments whose master row is switched off cannot newly join a package (the form never offers them; this stops hand-made requests). */
  private async rejectInactiveMasters(run: Run, ids: number[]): Promise<void> {
    if (ids.length === 0) return;
    if ((await run(inactiveMasterQuery(ids))).length > 0) throw new BadRequestException({ error: 'invalid_treatment' });
  }

  /** Anything that reads or writes the price_option_key column: a missing column is its own answer (the column has to be added first). */
  private async withOptionColumn<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (columnMissing(e)) {
        this.log.warn(`price_option_key column missing: ${(e as Error)?.message}`);
        throw new ServiceUnavailableException({ error: 'option_column_unavailable' });
      }
      throw e;
    }
  }

  /** Replaces the items of a package. */
  private storeItems(exec: Exec, packageId: number, treatments: PackageTreatmentInput[]): Promise<void> {
    return this.withOptionColumn(async () => {
      await exec(deletePackageItemsQuery(packageId));
      for (let i = 0; i < treatments.length; i++) await exec(insertPackageItemQuery(packageId, treatments[i].treatmentId, i + 1, treatments[i].optionKey));
    });
  }

  async create(scope: Scope, actor: Actor, hospitalId: number, body: unknown): Promise<PackagesView & { id: number }> {
    await this.allowWrite(scope, actor, hospitalId);
    const parsed = parseCreateBody(body);
    if (!parsed.ok) throw new BadRequestException(parsed.body);
    const input: PackageInput = parsed.input;
    const id = await this.tx(hospitalId, async (run, exec) => {
      await this.rejectInactiveMasters(run, input.treatments.map((t) => t.treatmentId));
      const total = await this.checkedTotal(run, hospitalId, input.treatments, input.price);
      const packageId = num((await exec(insertPackageQuery(hospitalId, input, total))).insertId);
      await this.storeItems(exec, packageId, input.treatments);
      return packageId;
    });
    this.log.log(`hospital packages: admin=${actor.id} hospital=${hospitalId} create package=${id} treatments=${input.treatments.length}`);
    return { id, ...(await this.reads.list(scope, actor, hospitalId)) };
  }

  /**
   * Changes the given fields. A new price or a new treatment list works the total out again from today's prices and the package price may not be above it;
   * a change of name, description or active state alone never touches the stored total (so renaming is never blocked by prices that moved).
   */
  async update(scope: Scope, actor: Actor, hospitalId: number, packageId: number, body: unknown): Promise<PackagesView> {
    await this.allowWrite(scope, actor, hospitalId);
    const parsed = parsePatchBody(body);
    if (!parsed.ok) throw new BadRequestException(parsed.body);
    const patch: PackagePatch = parsed.patch;
    await this.tx(hospitalId, async (run, exec) => {
      const rows = packageId > 0 ? await run(lockPackageQuery(hospitalId, packageId)) : [];
      if (rows.length === 0) throw new NotFoundException({ error: 'not_found' });
      const current = rows[0];
      const price = patch.price ?? num(current.package_price);
      let original = num(current.original_price);
      if (patch.treatments !== undefined || patch.price !== undefined) {
        let treatments = patch.treatments;
        if (treatments === undefined) {
          // the stored items: a picked option that is gone counts as "the cheapest" (what the list shows too)
          const stored = await this.withOptionColumn(() => run(packageTreatmentsQuery(packageId)));
          const book = buildPriceBook(await run(optionRowsQuery(hospitalId, stored.map((r) => num(r.treatment_id)))));
          treatments = stored.map((r) => {
            const key = str(r.price_option_key) || null;
            const options = book.options.get(num(r.treatment_id)) ?? [];
            return { treatmentId: num(r.treatment_id), optionKey: key && resolveOption(options, key).changed ? null : key };
          });
          if (treatments.length === 0) throw new BadRequestException({ error: 'no_treatments' });
        }
        if (patch.treatments !== undefined) {
          // only treatments the package does not hold yet are checked, so an old package never gets stuck on a master switched off later
          const held = new Set((await this.withOptionColumn(() => run(packageTreatmentsQuery(packageId)))).map((r) => num(r.treatment_id)));
          await this.rejectInactiveMasters(run, patch.treatments.map((t) => t.treatmentId).filter((id) => !held.has(id)));
        }
        original = await this.checkedTotal(run, hospitalId, treatments, price);
        if (patch.treatments !== undefined) await this.storeItems(exec, packageId, patch.treatments);
      }
      if (patch.name !== undefined || patch.description !== undefined || patch.price !== undefined || patch.treatments !== undefined) {
        await exec(updatePackageQuery(hospitalId, packageId, patch.name ?? str(current.name), patch.description ?? str(current.description), price, original));
      }
      if (patch.isActive !== undefined) await exec(setPackageActiveQuery(hospitalId, packageId, patch.isActive));
    });
    this.log.log(`hospital packages: admin=${actor.id} hospital=${hospitalId} update package=${packageId} fields=${Object.keys(patch).join(',')}`);
    return this.reads.list(scope, actor, hospitalId);
  }

  /** Soft delete: the package disappears from every list but its rows stay. */
  async remove(scope: Scope, actor: Actor, hospitalId: number, packageId: number): Promise<PackagesView & { removed: true }> {
    await this.allowWrite(scope, actor, hospitalId);
    await this.tx(hospitalId, async (run, exec) => {
      const rows = packageId > 0 ? await run(lockPackageQuery(hospitalId, packageId)) : [];
      if (rows.length === 0) throw new NotFoundException({ error: 'not_found' });
      await exec(deletePackageQuery(hospitalId, packageId));
    });
    this.log.log(`hospital packages: admin=${actor.id} hospital=${hospitalId} delete package=${packageId}`);
    return { removed: true, ...(await this.reads.list(scope, actor, hospitalId)) };
  }
}
