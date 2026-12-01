/** Pure parts of the treatment packages of a hospital: checking the request bodies, the SQL statements, the price rules and the shape of the answers. */
import { dateOrNull, num, Query, str } from './hospitals.logic';

type Row = Record<string, unknown>;

export const PACKAGE_NAME_MAX = 200;
export const PACKAGE_DESCRIPTION_MAX = 5000;
/** The price columns are INT; prices are counted in 만원 like everywhere else on the treatment pages. */
export const PACKAGE_PRICE_MAX = 2_147_483_647;
/** Treatments in one package. */
export const PACKAGE_TREATMENT_LIMIT = 100;
const MAX_ID = 2_147_483_647;

/** Characters (not UTF-16 units), the way the PHP page counts them. */
const length = (s: string): number => Array.from(s).length;

export type PackageField = 'name' | 'description' | 'price' | 'isActive';
export type PackageBodyError = { error: 'invalid_field'; field?: PackageField } | { error: 'no_treatments' };

export interface PackageInput {
  name: string;
  description: string;
  price: number;
  treatmentIds: number[];
}
export interface PackagePatch {
  name?: string;
  description?: string;
  price?: number;
  treatmentIds?: number[];
  isActive?: 0 | 1;
}
export type CreateParsed = { ok: true; input: PackageInput } | { ok: false; body: PackageBodyError };
export type PatchParsed = { ok: true; patch: PackagePatch } | { ok: false; body: PackageBodyError };

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

function parseName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s !== '' && length(s) <= PACKAGE_NAME_MAX ? s : null;
}
function parseDescription(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return length(s) <= PACKAGE_DESCRIPTION_MAX ? s : null;
}
function parsePrice(v: unknown): number | null {
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= PACKAGE_PRICE_MAX ? v : null;
}
/** Distinct positive integer ids in the order sent; anything else (also none, or more than the limit) is null. */
export function parseTreatmentIds(v: unknown): number[] | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > PACKAGE_TREATMENT_LIMIT) return null;
  const ids: number[] = [];
  for (const x of v) {
    if (typeof x !== 'number' || !Number.isInteger(x) || x <= 0 || x > MAX_ID) return null;
    if (!ids.includes(x)) ids.push(x);
  }
  return ids;
}

/** { name, description?, price, treatmentIds }: name and price are required, the description defaults to "". */
export function parseCreateBody(body: unknown): CreateParsed {
  if (!isObject(body)) return { ok: false, body: { error: 'invalid_field' } };
  const name = parseName(body.name);
  if (name === null) return { ok: false, body: { error: 'invalid_field', field: 'name' } };
  const description = body.description === undefined ? '' : parseDescription(body.description);
  if (description === null) return { ok: false, body: { error: 'invalid_field', field: 'description' } };
  const price = parsePrice(body.price);
  if (price === null) return { ok: false, body: { error: 'invalid_field', field: 'price' } };
  const treatmentIds = parseTreatmentIds(body.treatmentIds);
  if (treatmentIds === null) return { ok: false, body: { error: 'no_treatments' } };
  return { ok: true, input: { name, description, price, treatmentIds } };
}

/** The same fields, each optional (at least one); isActive is an explicit boolean so repeating a request changes nothing more. */
export function parsePatchBody(body: unknown): PatchParsed {
  if (!isObject(body)) return { ok: false, body: { error: 'invalid_field' } };
  const patch: PackagePatch = {};
  if (body.name !== undefined) {
    const name = parseName(body.name);
    if (name === null) return { ok: false, body: { error: 'invalid_field', field: 'name' } };
    patch.name = name;
  }
  if (body.description !== undefined) {
    const description = parseDescription(body.description);
    if (description === null) return { ok: false, body: { error: 'invalid_field', field: 'description' } };
    patch.description = description;
  }
  if (body.price !== undefined) {
    const price = parsePrice(body.price);
    if (price === null) return { ok: false, body: { error: 'invalid_field', field: 'price' } };
    patch.price = price;
  }
  if (body.treatmentIds !== undefined) {
    const ids = parseTreatmentIds(body.treatmentIds);
    if (ids === null) return { ok: false, body: { error: 'no_treatments' } };
    patch.treatmentIds = ids;
  }
  if (body.isActive !== undefined) {
    if (typeof body.isActive !== 'boolean') return { ok: false, body: { error: 'invalid_field', field: 'isActive' } };
    patch.isActive = body.isActive ? 1 : 0;
  }
  if (Object.keys(patch).length === 0) return { ok: false, body: { error: 'invalid_field' } };
  return { ok: true, patch };
}

// ---- price rules ----

export type PriceProblem = 'missing_price' | 'no_prices' | 'price_above_total';

/** Prices of the chosen treatments are the hospital's own current prices; the client never sends the total. */
export function totalOf(ids: number[], prices: Map<number, number>): number {
  return ids.reduce((sum, id) => sum + Math.max(0, prices.get(id) ?? 0), 0);
}

/** null = fine; every chosen treatment must have a price, and the package price may not be above their total. */
export function priceProblem(ids: number[], prices: Map<number, number>, packagePrice: number): PriceProblem | null {
  if (ids.some((id) => (prices.get(id) ?? 0) <= 0)) return 'missing_price';
  const total = totalOf(ids, prices);
  if (total <= 0) return 'no_prices';
  return packagePrice > total ? 'price_above_total' : null;
}

/** Percent off with one decimal (same as the PHP page); 0 when there is no total to compare with. */
export const discountPercent = (original: number, price: number): number =>
  original > 0 ? Math.round(((original - price) / original) * 1000) / 10 : 0;

// ---- reads (read pool) ----

const placeholders = (n: number): string => Array.from({ length: n }, () => '?').join(',');

/**
 * The hospital's own price of a treatment: its lowest positive price option, else the lowest listed minimum, else the maximum, else 0.
 * `ht` is the alias of gangnamunni_hospital_treatments in the query that embeds this.
 */
const ACTUAL_PRICE_SQL = (ht: string): string =>
  `COALESCE((SELECT MIN(hp.price) FROM gangnamunni_hospital_treatment_prices hp WHERE hp.hospital_treatment_id = ${ht}.id AND hp.price > 0), NULLIF(${ht}.price_min, 0), NULLIF(${ht}.price_max, 0), 0)`;

export const packagesQuery = (hospitalId: number): Query => ({
  sql: `SELECT id, hospital_id, name, description, package_price, original_price, is_active, created_at, updated_at
    FROM gangnamunni_treatment_packages WHERE hospital_id = ? AND deleted_at IS NULL
    ORDER BY is_active DESC, created_at DESC, id DESC`,
  values: [hospitalId],
});

export const packageItemsQuery = (hospitalId: number, packageIds: number[]): Query => ({
  sql: `SELECT pi.package_id, pi.treatment_id, pi.sort_order, tm.name AS treatment_name, tc.name AS category_name,
      COALESCE((SELECT MIN(${ACTUAL_PRICE_SQL('ht')}) FROM gangnamunni_hospital_treatments ht
        WHERE ht.hospital_id = ? AND ht.treatment_id = pi.treatment_id AND ht.status = 'active' AND ht.is_active = 1), 0) AS actual_price,
      EXISTS (SELECT 1 FROM gangnamunni_hospital_treatments ht2
        WHERE ht2.hospital_id = ? AND ht2.treatment_id = pi.treatment_id AND ht2.status = 'active' AND ht2.is_active = 1) AS assigned
    FROM gangnamunni_treatment_package_items pi
    LEFT JOIN gangnamunni_treatment_master tm ON tm.id = pi.treatment_id
    LEFT JOIN gangnamunni_treatment_categories tc ON tc.id = tm.category_id
    WHERE pi.package_id IN (${placeholders(packageIds.length)})
    ORDER BY pi.package_id ASC, pi.sort_order ASC, pi.id ASC`,
  values: [hospitalId, hospitalId, ...packageIds],
});

export const packageStatsQuery = (hospitalId: number): Query => ({
  sql: `SELECT COUNT(*) AS total, COALESCE(SUM(is_active), 0) AS active_count,
      AVG(CASE WHEN original_price > 0 THEN ROUND((original_price - package_price) / original_price * 100, 1) ELSE 0 END) AS avg_discount
    FROM gangnamunni_treatment_packages WHERE hospital_id = ? AND deleted_at IS NULL`,
  values: [hospitalId],
});

/** What a package of this hospital can be made of: its active assignments (one row per treatment) with the hospital's own price. */
export const availableTreatmentsQuery = (hospitalId: number): Query => ({
  sql: `SELECT tm.id, tm.name, tm.category_id, tc.name AS category_name, MIN(${ACTUAL_PRICE_SQL('ht')}) AS actual_price
    FROM gangnamunni_hospital_treatments ht
    JOIN gangnamunni_treatment_master tm ON tm.id = ht.treatment_id
    LEFT JOIN gangnamunni_treatment_categories tc ON tc.id = tm.category_id
    WHERE ht.hospital_id = ? AND ht.status = 'active' AND ht.is_active = 1 AND tm.is_active = 1
    GROUP BY tm.id, tm.name, tm.category_id, tc.name, tc.sort_order
    ORDER BY tc.sort_order ASC, tc.name ASC, tm.name ASC`,
  values: [hospitalId],
});

/** The hospital that owns a live (not deleted) package; the scope is checked against this, never against a client-sent hospital id. */
export const packageOwnerQuery = (packageId: number): Query => ({
  sql: 'SELECT hospital_id FROM gangnamunni_treatment_packages WHERE id = ? AND deleted_at IS NULL LIMIT 1',
  values: [packageId],
});

// ---- writes (write pool, inside one transaction) ----

/** Of the given treatments, those that are active assignments of the hospital. */
export const assignedTreatmentIdsQuery = (hospitalId: number, ids: number[]): Query => ({
  sql: `SELECT DISTINCT treatment_id FROM gangnamunni_hospital_treatments
    WHERE hospital_id = ? AND status = 'active' AND is_active = 1 AND treatment_id IN (${placeholders(ids.length)})`,
  values: [hospitalId, ...ids],
});

export const actualPricesQuery = (hospitalId: number, ids: number[]): Query => ({
  sql: `SELECT ht.treatment_id, MIN(${ACTUAL_PRICE_SQL('ht')}) AS actual_price
    FROM gangnamunni_hospital_treatments ht
    WHERE ht.hospital_id = ? AND ht.status = 'active' AND ht.is_active = 1 AND ht.treatment_id IN (${placeholders(ids.length)})
    GROUP BY ht.treatment_id`,
  values: [hospitalId, ...ids],
});

/** Locks the live package row of this hospital for the rest of the transaction. */
export const lockPackageQuery = (hospitalId: number, packageId: number): Query => ({
  sql: 'SELECT id, package_price, original_price, is_active FROM gangnamunni_treatment_packages WHERE id = ? AND hospital_id = ? AND deleted_at IS NULL LIMIT 1 FOR UPDATE',
  values: [packageId, hospitalId],
});

export const packageTreatmentIdsQuery = (packageId: number): Query => ({
  sql: 'SELECT treatment_id FROM gangnamunni_treatment_package_items WHERE package_id = ? ORDER BY sort_order ASC, id ASC',
  values: [packageId],
});

export const insertPackageQuery = (hospitalId: number, p: PackageInput, originalPrice: number): Query => ({
  sql: `INSERT INTO gangnamunni_treatment_packages (hospital_id, name, description, package_price, original_price, is_active) VALUES (?, ?, ?, ?, ?, 1)`,
  values: [hospitalId, p.name, p.description, p.price, originalPrice],
});

export const updatePackageQuery = (hospitalId: number, packageId: number, name: string, description: string, price: number, originalPrice: number): Query => ({
  sql: `UPDATE gangnamunni_treatment_packages SET name = ?, description = ?, package_price = ?, original_price = ?, updated_at = NOW()
    WHERE id = ? AND hospital_id = ? AND deleted_at IS NULL`,
  values: [name, description, price, originalPrice, packageId, hospitalId],
});

export const setPackageActiveQuery = (hospitalId: number, packageId: number, active: 0 | 1): Query => ({
  sql: 'UPDATE gangnamunni_treatment_packages SET is_active = ?, updated_at = NOW() WHERE id = ? AND hospital_id = ? AND deleted_at IS NULL',
  values: [active, packageId, hospitalId],
});

/** Soft delete: the row stays (deleted_at), the package is no longer active. */
export const deletePackageQuery = (hospitalId: number, packageId: number): Query => ({
  sql: 'UPDATE gangnamunni_treatment_packages SET is_active = 0, deleted_at = NOW(), updated_at = NOW() WHERE id = ? AND hospital_id = ? AND deleted_at IS NULL',
  values: [packageId, hospitalId],
});

export const deletePackageItemsQuery = (packageId: number): Query => ({
  sql: 'DELETE FROM gangnamunni_treatment_package_items WHERE package_id = ?',
  values: [packageId],
});

export const insertPackageItemQuery = (packageId: number, treatmentId: number, sortOrder: number): Query => ({
  sql: 'INSERT INTO gangnamunni_treatment_package_items (package_id, treatment_id, sort_order) VALUES (?, ?, ?)',
  values: [packageId, treatmentId, sortOrder],
});

// ---- the answers ----

export interface PackageTreatment {
  treatmentId: number;
  name: string;
  categoryName: string;
  /** The hospital's current price in 만원; 0 = none. */
  price: number;
  /** false = the hospital no longer has this treatment active (the price is then 0). */
  assigned: boolean;
}
export interface PackageItem {
  id: number;
  name: string;
  description: string;
  packagePrice: number;
  originalPrice: number;
  discountPercent: number;
  isActive: boolean;
  treatments: PackageTreatment[];
  createdAt: string | null;
  updatedAt: string | null;
}
export interface PackageStats {
  total: number;
  active: number;
  avgDiscount: number;
}
export interface AvailableTreatment {
  id: number;
  name: string;
  categoryName: string;
  /** The hospital's current price in 만원; 0 = none, such a treatment cannot be part of a package. */
  price: number;
  priced: boolean;
}
export interface PackagesView {
  items: PackageItem[];
  count: number;
  stats: PackageStats;
  available: AvailableTreatment[];
  canManage: boolean;
  writeEnabled: boolean;
}

/** Category shown for a treatment without one (same label as the PHP page). */
const NO_CATEGORY = '미분류';

export function buildPackages(rows: Row[], itemRows: Row[]): PackageItem[] {
  const byPackage = new Map<number, PackageTreatment[]>();
  for (const r of itemRows) {
    const packageId = num(r.package_id);
    const price = Math.max(0, num(r.actual_price));
    const list = byPackage.get(packageId) ?? [];
    list.push({
      treatmentId: num(r.treatment_id),
      name: str(r.treatment_name),
      categoryName: str(r.category_name) || NO_CATEGORY,
      price,
      assigned: num(r.assigned) === 1,
    });
    byPackage.set(packageId, list);
  }
  return rows.map((r) => {
    const originalPrice = num(r.original_price);
    const packagePrice = num(r.package_price);
    return {
      id: num(r.id),
      name: str(r.name),
      description: str(r.description),
      packagePrice,
      originalPrice,
      discountPercent: discountPercent(originalPrice, packagePrice),
      isActive: num(r.is_active) === 1,
      treatments: byPackage.get(num(r.id)) ?? [],
      createdAt: dateOrNull(r.created_at),
      updatedAt: dateOrNull(r.updated_at),
    };
  });
}

export const buildPackageStats = (r: Row | null | undefined): PackageStats => ({
  total: num(r?.total),
  active: num(r?.active_count),
  avgDiscount: Math.round(num(r?.avg_discount) * 10) / 10,
});

export const buildAvailableTreatments = (rows: Row[]): AvailableTreatment[] =>
  rows.map((r) => {
    const price = Math.max(0, num(r.actual_price));
    return { id: num(r.id), name: str(r.name), categoryName: str(r.category_name) || NO_CATEGORY, price, priced: price > 0 };
  });

/** Prices by treatment id from actualPricesQuery rows. */
export function priceMap(rows: Row[]): Map<number, number> {
  const m = new Map<number, number>();
  for (const r of rows) m.set(num(r.treatment_id), Math.max(0, num(r.actual_price)));
  return m;
}
