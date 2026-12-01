/**
 * Pure parts of the treatment packages of a hospital: checking the request bodies, the SQL statements, the price rules and the shape of the answers.
 * Prices are whole won (원), like the price options of the treatments.
 */
import { createHash } from 'crypto';
import { HOSPITAL_ROLES, SUPER_ADMIN_ROLE } from '../admin-auth/admin.guard';
import { dateOrNull, num, Query, str } from './hospitals.logic';
import { formatDosage } from './hospitals.treatments.logic';

type Row = Record<string, unknown>;

export const PACKAGE_NAME_MAX = 200;
export const PACKAGE_DESCRIPTION_MAX = 5000;
/** The price columns are INT. */
export const PACKAGE_PRICE_MAX = 2_147_483_647;
/** Treatments in one package. */
export const PACKAGE_TREATMENT_LIMIT = 100;
const MAX_ID = 2_147_483_647;
/** Package names shown for one treatment in the "it is part of packages" notice. */
export const PACKAGE_NAMES_SHOWN = 5;

/** A super admin, and the hospital accounts of the hospital in question (the hospital scope itself is checked by the caller). */
export const canManagePackages = (role: string): boolean => role === SUPER_ADMIN_ROLE || HOSPITAL_ROLES.includes(role);

/** Characters (not UTF-16 units), the way the PHP page counts them. */
const length = (s: string): number => Array.from(s).length;

export type PackageField = 'name' | 'description' | 'price' | 'isActive' | 'treatments';
export type PackageBodyError = { error: 'invalid_field'; field?: PackageField } | { error: 'no_treatments' };

/** One treatment of a package; `optionKey` = the price option picked for it (null = the cheapest one). */
export interface PackageTreatmentInput {
  treatmentId: number;
  optionKey: string | null;
}
export interface PackageInput {
  name: string;
  description: string;
  price: number;
  treatments: PackageTreatmentInput[];
}
export interface PackagePatch {
  name?: string;
  description?: string;
  price?: number;
  treatments?: PackageTreatmentInput[];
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

const OPTION_KEY = /^[0-9a-f]{40}$/;

/** [{ treatmentId, optionKey? }]: distinct treatments in the order sent; 'none' = no list / empty / too long, 'invalid' = a bad entry. */
export function parseTreatments(v: unknown): PackageTreatmentInput[] | 'none' | 'invalid' {
  if (!Array.isArray(v) || v.length === 0 || v.length > PACKAGE_TREATMENT_LIMIT) return 'none';
  const out: PackageTreatmentInput[] = [];
  for (const x of v) {
    if (!isObject(x)) return 'invalid';
    const id = x.treatmentId;
    if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0 || id > MAX_ID) return 'invalid';
    const k = x.optionKey;
    let optionKey: string | null = null;
    if (k !== undefined && k !== null && k !== '') {
      if (typeof k !== 'string' || !OPTION_KEY.test(k)) return 'invalid';
      optionKey = k;
    }
    if (!out.some((t) => t.treatmentId === id)) out.push({ treatmentId: id, optionKey });
  }
  return out;
}

const treatmentsError = (r: 'none' | 'invalid'): PackageBodyError => (r === 'none' ? { error: 'no_treatments' } : { error: 'invalid_field', field: 'treatments' });

/** { name, description?, price, treatments }: name and price are required, the description defaults to "". */
export function parseCreateBody(body: unknown): CreateParsed {
  if (!isObject(body)) return { ok: false, body: { error: 'invalid_field' } };
  const name = parseName(body.name);
  if (name === null) return { ok: false, body: { error: 'invalid_field', field: 'name' } };
  const description = body.description === undefined ? '' : parseDescription(body.description);
  if (description === null) return { ok: false, body: { error: 'invalid_field', field: 'description' } };
  const price = parsePrice(body.price);
  if (price === null) return { ok: false, body: { error: 'invalid_field', field: 'price' } };
  const treatments = parseTreatments(body.treatments);
  if (typeof treatments === 'string') return { ok: false, body: treatmentsError(treatments) };
  return { ok: true, input: { name, description, price, treatments } };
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
  if (body.treatments !== undefined) {
    const treatments = parseTreatments(body.treatments);
    if (typeof treatments === 'string') return { ok: false, body: treatmentsError(treatments) };
    patch.treatments = treatments;
  }
  if (body.isActive !== undefined) {
    if (typeof body.isActive !== 'boolean') return { ok: false, body: { error: 'invalid_field', field: 'isActive' } };
    patch.isActive = body.isActive ? 1 : 0;
  }
  if (Object.keys(patch).length === 0) return { ok: false, body: { error: 'invalid_field' } };
  return { ok: true, patch };
}

// ---- price options of a treatment ----

/** One price option of a treatment (a row of the price option table, or the old single price of an assignment without options: key ''). */
export interface PackageOption {
  /** sha1 of name / body part / dosage / unit; stays the same when the price form is saved again. '' = the old single price. */
  key: string;
  optionName: string;
  bodyPart: string;
  dosageValue: string;
  dosageUnit: string;
  regularPrice: number;
  price: number;
  /** What a package counts: the regular price (정가), or the sale price when there is no regular price. Always above 0. */
  effectivePrice: number;
  isRepresentative: boolean;
}

/** The price a package counts for an option: the regular price (정가), else the sale price (할인가), else 0. */
export const effectivePrice = (regularPrice: number, price: number): number => (regularPrice > 0 ? regularPrice : price > 0 ? price : 0);

export const optionKey = (o: { optionName: string; bodyPart: string; dosageValue: string; dosageUnit: string }): string =>
  createHash('sha1').update(JSON.stringify([o.optionName.trim(), o.bodyPart.trim(), o.dosageValue.trim(), o.dosageUnit.trim()])).digest('hex');

/** What the hospital can price: its active assignments with their options. `options` holds only priced options. */
export interface PriceBook {
  options: Map<number, PackageOption[]>;
  /** treatments that are active assignments of the hospital */
  assigned: Set<number>;
}

/**
 * Rows of optionRowsQuery -> the price book. An assignment with priced options offers those; one without offers its old single price
 * (the smaller positive of price_min / price_max, as the PHP page does) under key ''. Equal options of two assignments count once.
 */
export function buildPriceBook(rows: Row[]): PriceBook {
  type Assignment = { treatmentId: number; legacy: number; options: PackageOption[] };
  const assignments = new Map<number, Assignment>();
  const order: number[] = [];
  const assigned = new Set<number>();
  for (const r of rows) {
    const htId = num(r.ht_id);
    const treatmentId = num(r.treatment_id);
    assigned.add(treatmentId);
    let a = assignments.get(htId);
    if (!a) {
      const min = Math.trunc(num(r.price_min));
      const max = Math.trunc(num(r.price_max));
      a = { treatmentId, legacy: min > 0 ? min : max > 0 ? max : 0, options: [] };
      assignments.set(htId, a);
      order.push(htId);
    }
    if (r.hp_id === null || r.hp_id === undefined) continue;
    const regularPrice = Math.trunc(num(r.regular_price));
    const price = Math.trunc(num(r.price));
    const eff = effectivePrice(regularPrice, price);
    if (eff <= 0) continue;
    const base = { optionName: str(r.option_name), bodyPart: str(r.body_part), dosageValue: formatDosage(r.dosage_value), dosageUnit: str(r.dosage_unit) };
    a.options.push({ key: optionKey(base), ...base, regularPrice, price, effectivePrice: eff, isRepresentative: num(r.is_representative) === 1 });
  }
  const options = new Map<number, PackageOption[]>();
  for (const htId of order) {
    const a = assignments.get(htId)!;
    const list = options.get(a.treatmentId) ?? [];
    const offered = a.options.length > 0
      ? a.options
      : a.legacy > 0 ? [{ key: '', optionName: '', bodyPart: '', dosageValue: '', dosageUnit: '', regularPrice: 0, price: a.legacy, effectivePrice: a.legacy, isRepresentative: false }] : [];
    for (const o of offered) if (!list.some((x) => x.key === o.key)) list.push(o);
    options.set(a.treatmentId, list);
  }
  return { options, assigned };
}

/** The cheapest option (the representative one first when prices tie); null = nothing priced. */
export function cheapestOption(options: PackageOption[]): PackageOption | null {
  let best: PackageOption | null = null;
  for (const o of options) {
    if (!best || o.effectivePrice < best.effectivePrice || (o.effectivePrice === best.effectivePrice && o.isRepresentative && !best.isRepresentative)) best = o;
  }
  return best;
}

/**
 * The option a package counts for a treatment: the one picked (by key), else the cheapest.
 * `changed` = a key was picked but the treatment no longer has such an option (the package falls back to the cheapest and the admin should pick again).
 */
export function resolveOption(options: PackageOption[], chosenKey: string | null): { option: PackageOption | null; changed: boolean } {
  if (options.length === 0) return { option: null, changed: false };
  if (chosenKey) {
    const found = options.find((o) => o.key === chosenKey);
    if (found) return { option: found, changed: false };
    return { option: cheapestOption(options), changed: true };
  }
  return { option: cheapestOption(options), changed: false };
}

// ---- price rules ----

export type PriceProblem = 'invalid_treatment' | 'missing_price' | 'no_prices' | 'price_above_total' | 'invalid_option';

/** What the chosen treatments cost in total (not an active assignment of the hospital: 'invalid_treatment'; no priced option: 'missing_price'; a picked key that is gone: 'invalid_option'). */
export function priceSelection(inputs: PackageTreatmentInput[], book: PriceBook): { total: number; problem: PriceProblem | null } {
  let total = 0;
  for (const t of inputs) {
    const options = book.options.get(t.treatmentId) ?? [];
    if (!book.assigned.has(t.treatmentId)) return { total: 0, problem: 'invalid_treatment' };
    if (options.length === 0) return { total: 0, problem: 'missing_price' };
    if (t.optionKey && !options.some((o) => o.key === t.optionKey)) return { total: 0, problem: 'invalid_option' };
    total += resolveOption(options, t.optionKey).option!.effectivePrice;
  }
  return { total, problem: total <= 0 ? 'no_prices' : null };
}

/** null = fine; the package price may not be above the total of the chosen treatments. */
export const packagePriceProblem = (total: number, packagePrice: number): PriceProblem | null => (packagePrice > total ? 'price_above_total' : null);

/** Percent off with one decimal (same as the PHP page); 0 when there is no total to compare with. */
export const discountPercent = (original: number, price: number): number =>
  original > 0 ? Math.round(((original - price) / original) * 1000) / 10 : 0;

// ---- reads (read pool) ----

const placeholders = (n: number): string => Array.from({ length: n }, () => '?').join(',');

export const packagesQuery = (hospitalId: number): Query => ({
  sql: `SELECT id, hospital_id, name, description, package_price, original_price, is_active, created_at, updated_at
    FROM gangnamunni_treatment_packages WHERE hospital_id = ? AND deleted_at IS NULL
    ORDER BY is_active DESC, created_at DESC, id DESC`,
  values: [hospitalId],
});

/** Items of the given packages; `withKey` = the price_option_key column exists (without it the picked options are unknown: the cheapest counts). */
export const packageItemsQuery = (hospitalId: number, packageIds: number[], withKey: boolean): Query => ({
  sql: `SELECT pi.package_id, pi.treatment_id, pi.sort_order${withKey ? ', pi.price_option_key' : ''}, tm.name AS treatment_name, tc.name AS category_name,
      EXISTS (SELECT 1 FROM gangnamunni_hospital_treatments ht
        WHERE ht.hospital_id = ? AND ht.treatment_id = pi.treatment_id AND ht.status = 'active' AND ht.is_active = 1) AS assigned
    FROM gangnamunni_treatment_package_items pi
    LEFT JOIN gangnamunni_treatment_master tm ON tm.id = pi.treatment_id
    LEFT JOIN gangnamunni_treatment_categories tc ON tc.id = tm.category_id
    WHERE pi.package_id IN (${placeholders(packageIds.length)})
    ORDER BY pi.package_id ASC, pi.sort_order ASC, pi.id ASC`,
  values: [hospitalId, ...packageIds],
});

export const packageStatsQuery = (hospitalId: number): Query => ({
  sql: `SELECT COUNT(*) AS total, COALESCE(SUM(is_active), 0) AS active_count,
      AVG(CASE WHEN original_price > 0 THEN ROUND((original_price - package_price) / original_price * 100, 1) ELSE 0 END) AS avg_discount
    FROM gangnamunni_treatment_packages WHERE hospital_id = ? AND deleted_at IS NULL`,
  values: [hospitalId],
});

/** The treatments a package of this hospital can be made of (active assignments, one row per treatment). */
export const availableTreatmentsQuery = (hospitalId: number): Query => ({
  sql: `SELECT DISTINCT tm.id, tm.name, tm.category_id, tc.name AS category_name, tc.sort_order AS category_order
    FROM gangnamunni_hospital_treatments ht
    JOIN gangnamunni_treatment_master tm ON tm.id = ht.treatment_id
    LEFT JOIN gangnamunni_treatment_categories tc ON tc.id = tm.category_id
    WHERE ht.hospital_id = ? AND ht.status = 'active' AND ht.is_active = 1 AND tm.is_active = 1
    ORDER BY tc.sort_order ASC, tc.name ASC, tm.name ASC`,
  values: [hospitalId],
});

/** Of these treatment ids, the ones whose master row is switched off (a package may not newly take them). */
export const inactiveMasterQuery = (treatmentIds: number[]): Query =>
  treatmentIds.length === 0
    ? { sql: 'SELECT 1 AS none FROM DUAL WHERE 1 = 0', values: [] }
    : { sql: `SELECT id FROM gangnamunni_treatment_master WHERE id IN (${placeholders(treatmentIds.length)}) AND is_active = 0`, values: treatmentIds };

/**
 * Active assignments of the hospital with their price option rows (one row per option, one row for an assignment without options).
 * `treatmentIds` limits it to those treatments (an empty list gives nothing); null = all.
 */
export const optionRowsQuery = (hospitalId: number, treatmentIds: number[] | null): Query => {
  if (treatmentIds !== null && treatmentIds.length === 0) return { sql: 'SELECT 1 AS none FROM DUAL WHERE 1 = 0', values: [] };
  return {
    sql: `SELECT ht.id AS ht_id, ht.treatment_id, ht.price_min, ht.price_max,
        hp.id AS hp_id, hp.option_name, hp.body_part, hp.dosage_value, hp.dosage_unit, hp.regular_price, hp.price, hp.is_representative
      FROM gangnamunni_hospital_treatments ht
      LEFT JOIN gangnamunni_hospital_treatment_prices hp ON hp.hospital_treatment_id = ht.id
      WHERE ht.hospital_id = ? AND ht.status = 'active' AND ht.is_active = 1${treatmentIds === null ? '' : ` AND ht.treatment_id IN (${placeholders(treatmentIds.length)})`}
      ORDER BY ht.treatment_id ASC, ht.id ASC, hp.sort_order ASC, hp.id ASC`,
    values: treatmentIds === null ? [hospitalId] : [hospitalId, ...treatmentIds],
  };
};

/** The hospital that owns a live (not deleted) package; the scope is checked against this, never against a client-sent hospital id. */
export const packageOwnerQuery = (packageId: number): Query => ({
  sql: 'SELECT hospital_id FROM gangnamunni_treatment_packages WHERE id = ? AND deleted_at IS NULL LIMIT 1',
  values: [packageId],
});

/** Which packages of the hospital hold which treatments (for the "this treatment is part of packages" notice). */
export const packageMembershipQuery = (hospitalId: number): Query => ({
  sql: `SELECT pi.treatment_id, p.id AS package_id, p.name
    FROM gangnamunni_treatment_package_items pi
    JOIN gangnamunni_treatment_packages p ON p.id = pi.package_id
    WHERE p.hospital_id = ? AND p.deleted_at IS NULL
    ORDER BY p.created_at DESC, p.id DESC`,
  values: [hospitalId],
});

// ---- writes (write pool, inside one transaction) ----

/** Locks the live package row of this hospital for the rest of the transaction. */
export const lockPackageQuery = (hospitalId: number, packageId: number): Query => ({
  sql: 'SELECT id, name, description, package_price, original_price, is_active FROM gangnamunni_treatment_packages WHERE id = ? AND hospital_id = ? AND deleted_at IS NULL LIMIT 1 FOR UPDATE',
  values: [packageId, hospitalId],
});

/** The treatments and picked options of a package, in order (only usable inside a transaction that locked the package). */
export const packageTreatmentsQuery = (packageId: number): Query => ({
  sql: 'SELECT treatment_id, price_option_key FROM gangnamunni_treatment_package_items WHERE package_id = ? ORDER BY sort_order ASC, id ASC',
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

export const insertPackageItemQuery = (packageId: number, treatmentId: number, sortOrder: number, key: string | null): Query => ({
  sql: 'INSERT INTO gangnamunni_treatment_package_items (package_id, treatment_id, sort_order, price_option_key) VALUES (?, ?, ?, ?)',
  values: [packageId, treatmentId, sortOrder, key],
});

// ---- the answers ----

export interface PackageTreatment {
  treatmentId: number;
  name: string;
  categoryName: string;
  /** false = the hospital no longer has this treatment active */
  assigned: boolean;
  /** The option counted now (the picked one, else the cheapest); null / '' fields when nothing is priced. */
  option: PackageOption | null;
  /** The key stored for this item (what the admin picked); null = the cheapest was meant. */
  pickedKey: string | null;
  /** The picked option is gone: the cheapest counts now and the admin should pick again. */
  optionChanged: boolean;
}
export interface PackageItem {
  id: number;
  name: string;
  description: string;
  packagePrice: number;
  /** The total of the treatments at today's prices (sum of the counted option's list price, else sale price). While some treatment has no current price (released, unpriced) it is the stored total. */
  originalPrice: number;
  /** The total stored when the package was saved (it differs from originalPrice when prices were edited afterwards). */
  storedOriginalPrice: number;
  /** The sum of today's prices of the treatments that still have one (0 when none). */
  currentTotal: number;
  /** The package price is above originalPrice (prices went down after the package was made): the admin has to lower it. */
  priceAboveTotal: boolean;
  /** Some treatment of the package is no longer registered (active) in the hospital. */
  hasUnassigned: boolean;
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
  /** Priced options to pick from; empty = no price, such a treatment cannot be part of a package. */
  options: PackageOption[];
  priced: boolean;
  /** The option counted when none is picked (the cheapest); null when nothing is priced or only the old single price exists. */
  defaultKey: string | null;
  defaultPrice: number;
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

export function buildPackages(rows: Row[], itemRows: Row[], book: PriceBook): PackageItem[] {
  const byPackage = new Map<number, PackageTreatment[]>();
  for (const r of itemRows) {
    const packageId = num(r.package_id);
    const treatmentId = num(r.treatment_id);
    const pickedKey = str(r.price_option_key) || null;
    const { option, changed } = resolveOption(book.options.get(treatmentId) ?? [], pickedKey);
    const list = byPackage.get(packageId) ?? [];
    list.push({
      treatmentId,
      name: str(r.treatment_name),
      categoryName: str(r.category_name) || NO_CATEGORY,
      assigned: num(r.assigned) === 1,
      option,
      pickedKey,
      optionChanged: changed,
    });
    byPackage.set(packageId, list);
  }
  return rows.map((r) => {
    const storedOriginalPrice = num(r.original_price);
    const packagePrice = num(r.package_price);
    const treatments = byPackage.get(num(r.id)) ?? [];
    const currentTotal = treatments.reduce((sum, t) => sum + (t.option?.effectivePrice ?? 0), 0);
    // every treatment still has a price today: the total follows the prices; otherwise the stored total is all there is
    const allPriced = treatments.length > 0 && treatments.every((t) => t.assigned && (t.option?.effectivePrice ?? 0) > 0);
    const originalPrice = allPriced ? currentTotal : storedOriginalPrice;
    return {
      id: num(r.id),
      name: str(r.name),
      description: str(r.description),
      packagePrice,
      originalPrice,
      storedOriginalPrice,
      currentTotal,
      priceAboveTotal: originalPrice > 0 && packagePrice > originalPrice,
      hasUnassigned: treatments.some((t) => !t.assigned),
      discountPercent: Math.max(0, discountPercent(originalPrice, packagePrice)),
      isActive: num(r.is_active) === 1,
      treatments,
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

export const buildAvailableTreatments = (rows: Row[], book: PriceBook): AvailableTreatment[] =>
  rows.map((r) => {
    const id = num(r.id);
    const options = book.options.get(id) ?? [];
    const cheapest = cheapestOption(options);
    return {
      id,
      name: str(r.name),
      categoryName: str(r.category_name) || NO_CATEGORY,
      options,
      priced: options.length > 0,
      defaultKey: cheapest && cheapest.key !== '' ? cheapest.key : null,
      defaultPrice: cheapest?.effectivePrice ?? 0,
    };
  });

/** Treatment id -> the packages (newest first) that hold it. */
export function buildMembership(rows: Row[]): Map<number, { id: number; name: string }[]> {
  const m = new Map<number, { id: number; name: string }[]>();
  for (const r of rows) {
    const id = num(r.treatment_id);
    const list = m.get(id) ?? [];
    if (!list.some((p) => p.id === num(r.package_id))) list.push({ id: num(r.package_id), name: str(r.name) });
    m.set(id, list);
  }
  return m;
}
