// The "treatment packages" card of the hospital page: the server's answer as typed data, and the rules the card shows.
// Reading goes through getJson, every change through sendJson, both only from here (never fetch in a component).

import { getJson, sendJson, type ApiResult, type WriteFailure, type WriteResult } from "./api";
import type { MessageKey } from "./i18n";

/** One price option a package can count (the key is what the server stores when the admin picks it; '' = the old single price). */
export type PackageOption = {
  key: string;
  optionName: string;
  bodyPart: string;
  dosageValue: string;
  dosageUnit: string;
  regularPrice: number;
  price: number;
  /** What a package counts: the list price (정가), else the sale price (할인가). Always above 0. */
  effectivePrice: number;
  isRepresentative: boolean;
};

export type PackageTreatment = {
  treatmentId: number;
  name: string;
  categoryName: string;
  /** false = the hospital no longer has this treatment active (it stays in the package). */
  assigned: boolean;
  /** The option counted now; null when nothing is priced. */
  option: PackageOption | null;
  /** The option key the admin picked; null = the cheapest was meant. */
  pickedKey: string | null;
  /** The picked option is gone: the cheapest counts now and the admin should pick again. */
  optionChanged: boolean;
};

export type HospitalPackage = {
  id: number;
  name: string;
  description: string;
  packagePrice: number;
  /** Today's total of the treatments (the stored total while some treatment has no current price). */
  originalPrice: number;
  storedOriginalPrice: number;
  currentTotal: number;
  /** The package price is above the total: shown in red, the admin lowers it. */
  priceAboveTotal: boolean;
  /** A treatment of the package is no longer registered at the hospital. */
  hasUnassigned: boolean;
  discountPercent: number;
  isActive: boolean;
  treatments: PackageTreatment[];
  createdAt: string | null;
  updatedAt: string | null;
};

export type PackageStats = { total: number; active: number; avgDiscount: number };

/** A treatment the hospital can put into a package. `options` empty = no price, it cannot be picked. */
export type PackageCandidate = {
  id: number;
  name: string;
  categoryName: string;
  options: PackageOption[];
  priced: boolean;
  defaultKey: string | null;
  defaultPrice: number;
};

export type PackageSet = {
  items: HospitalPackage[];
  stats: PackageStats;
  available: PackageCandidate[];
  /** This admin may create and change packages (role). */
  canManage: boolean;
  /** The server has the writing routes on. */
  writeEnabled: boolean;
};

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v !== null && typeof v === "object" ? (v as Json) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const bool = (v: unknown): boolean => v === true;
const strOrNull = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

function option(raw: unknown): PackageOption {
  const d = obj(raw);
  return {
    key: str(d.key),
    optionName: str(d.optionName),
    bodyPart: str(d.bodyPart),
    dosageValue: str(d.dosageValue),
    dosageUnit: str(d.dosageUnit),
    regularPrice: num(d.regularPrice),
    price: num(d.price),
    effectivePrice: num(d.effectivePrice),
    isRepresentative: bool(d.isRepresentative),
  };
}

function treatment(raw: unknown): PackageTreatment {
  const d = obj(raw);
  return {
    treatmentId: num(d.treatmentId),
    name: str(d.name),
    categoryName: str(d.categoryName),
    assigned: bool(d.assigned),
    option: d.option === null || d.option === undefined ? null : option(d.option),
    pickedKey: strOrNull(d.pickedKey),
    optionChanged: bool(d.optionChanged),
  };
}

function item(raw: unknown): HospitalPackage {
  const d = obj(raw);
  return {
    id: num(d.id),
    name: str(d.name),
    description: str(d.description),
    packagePrice: num(d.packagePrice),
    originalPrice: num(d.originalPrice),
    storedOriginalPrice: num(d.storedOriginalPrice),
    currentTotal: num(d.currentTotal),
    priceAboveTotal: bool(d.priceAboveTotal),
    hasUnassigned: bool(d.hasUnassigned),
    discountPercent: num(d.discountPercent),
    isActive: bool(d.isActive),
    treatments: list(d.treatments).map(treatment),
    createdAt: strOrNull(d.createdAt),
    updatedAt: strOrNull(d.updatedAt),
  };
}

function candidate(raw: unknown): PackageCandidate {
  const d = obj(raw);
  return {
    id: num(d.id),
    name: str(d.name),
    categoryName: str(d.categoryName),
    options: list(d.options).map(option),
    priced: bool(d.priced),
    defaultKey: strOrNull(d.defaultKey),
    defaultPrice: num(d.defaultPrice),
  };
}

export function packageSet(v: unknown): PackageSet {
  const d = obj(v);
  const stats = obj(d.stats);
  return {
    items: list(d.items).map(item).filter((p) => p.id > 0),
    stats: { total: num(stats.total), active: num(stats.active), avgDiscount: num(stats.avgDiscount) },
    available: list(d.available).map(candidate).filter((c) => c.id > 0),
    canManage: bool(d.canManage),
    writeEnabled: bool(d.writeEnabled),
  };
}

const packagesPath = (hospitalId: number): string => `/v1/hospitals/${encodeURIComponent(String(hospitalId))}/packages`;

/** The packages of the hospital with their stats and, for an admin who may build packages, the treatments to build them from. Reads only. */
export async function hospitalPackages(hospitalId: number, signal?: AbortSignal): Promise<ApiResult<PackageSet>> {
  const res = await getJson(packagesPath(hospitalId), signal);
  return res.ok ? { ok: true, data: packageSet(res.data) } : res;
}

export type PackageTreatmentPick = { treatmentId: number; optionKey?: string };
export type PackageDraftBody = { name: string; description: string; price: number; treatments: PackageTreatmentPick[] };

const bodyOf = (b: PackageDraftBody): Record<string, unknown> => ({
  name: b.name,
  description: b.description,
  price: b.price,
  treatments: b.treatments.map((t) => (t.optionKey ? { treatmentId: t.treatmentId, optionKey: t.optionKey } : { treatmentId: t.treatmentId })),
});

const withSet = (res: WriteResult<Record<string, unknown>>): WriteResult<PackageSet> => (res.ok ? { ok: true, data: packageSet(res.data) } : res);

/** Creates a package. The answer is the fresh list. */
export async function createHospitalPackage(hospitalId: number, body: PackageDraftBody): Promise<WriteResult<PackageSet>> {
  return withSet(await sendJson("POST", packagesPath(hospitalId), bodyOf(body)));
}

/** Changes the given fields of a package (a new price or treatment list is checked again by the server). The answer is the fresh list. */
export async function updateHospitalPackage(
  hospitalId: number,
  packageId: number,
  fields: Partial<PackageDraftBody> & { isActive?: boolean },
): Promise<WriteResult<PackageSet>> {
  const body: Record<string, unknown> = {};
  if (fields.name !== undefined) body.name = fields.name;
  if (fields.description !== undefined) body.description = fields.description;
  if (fields.price !== undefined) body.price = fields.price;
  if (fields.isActive !== undefined) body.isActive = fields.isActive;
  if (fields.treatments !== undefined) body.treatments = bodyOf({ name: "", description: "", price: 0, treatments: fields.treatments }).treatments;
  return withSet(await sendJson("PATCH", `${packagesPath(hospitalId)}/${encodeURIComponent(String(packageId))}`, body));
}

/** Deletes a package (the server keeps the row, the package just disappears). The answer is the fresh list. */
export async function deleteHospitalPackage(hospitalId: number, packageId: number): Promise<WriteResult<PackageSet>> {
  return withSet(await sendJson("DELETE", `${packagesPath(hospitalId)}/${encodeURIComponent(String(packageId))}`));
}

// ---- what the card shows ----

/** Warnings of one package, most important first. Each is shown with an icon and text, never by colour alone. */
export type PackageWarning = "priceAboveTotal" | "unassigned" | "optionChanged";

export function packageWarnings(p: HospitalPackage): PackageWarning[] {
  const out: PackageWarning[] = [];
  if (p.priceAboveTotal) out.push("priceAboveTotal");
  if (p.hasUnassigned) out.push("unassigned");
  if (p.treatments.some((t) => t.assigned && t.optionChanged)) out.push("optionChanged");
  return out;
}

/** How many packages need the admin's attention (shown on the folded card). */
export const attentionCount = (items: readonly HospitalPackage[]): number => items.filter((p) => packageWarnings(p).length > 0).length;

/** The discount as shown: one decimal at most, "—" when the package has no valid discount (price above the total, no total). */
export function discountText(p: Pick<HospitalPackage, "originalPrice" | "packagePrice" | "discountPercent" | "priceAboveTotal">): string {
  if (p.priceAboveTotal || p.originalPrice <= 0) return "—";
  return `${Number(p.discountPercent.toFixed(1))}%`;
}

/** The part of an option that tells it apart: name, body part, dose. */
export function optionLabel(o: PackageOption): string {
  const dose = `${o.dosageValue}${o.dosageUnit}`.trim();
  return [o.optionName.trim(), o.bodyPart.split("||").map((s) => s.trim()).filter(Boolean).join(", "), dose].filter(Boolean).join(" · ");
}

/** The message of a refused package change. `refresh`: the list on screen is probably out of date. */
export function packageFailure(f: WriteFailure): { key: MessageKey; refresh: boolean } {
  if (f.status === 0) return { key: "h.e.pk.err.network", refresh: false };
  if (f.status === 400) {
    if (f.error === "price_above_total") return { key: "h.e.pk.err.aboveTotal", refresh: false };
    if (f.error === "no_treatments") return { key: "h.e.pk.err.noTreatments", refresh: false };
    if (f.error === "missing_price" || f.error === "no_prices") return { key: "h.e.pk.err.missingPrice", refresh: true };
    if (f.error === "invalid_treatment" || f.error === "invalid_option") return { key: "h.e.pk.err.invalidTreatment", refresh: true };
    return { key: "h.e.pk.err.invalidField", refresh: false };
  }
  if (f.status === 403) return { key: "h.e.pk.err.forbidden", refresh: false };
  if (f.status === 404) return { key: "h.e.pk.err.gone", refresh: true };
  if (f.status === 503) return { key: f.error === "option_column_unavailable" ? "h.e.pk.err.columnMissing" : "h.e.pk.err.unavailable", refresh: false };
  return { key: "h.e.pk.err.server", refresh: false };
}
