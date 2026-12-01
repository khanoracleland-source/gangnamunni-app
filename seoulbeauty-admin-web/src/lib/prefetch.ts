import { fetchAdmins, fetchCategoryBoard, fetchHospitals, fetchMemberSummary, fetchMembers, fetchTreatments, fetchTreatmentUnits } from "./api";
import { CACHE_ON } from "./config";
import { parseListQuery } from "./hospitals";
import { DEFAULT_QUERY as MEMBERS_QUERY } from "./members";

/**
 * What a page asks first when it opens without a search in the address. A menu link starts the same requests when the pointer
 * or finger reaches it, so the answer is already in memory by the click (lib/cache.ts keeps it for a short while).
 * Pages that move money or points (payments, points, bookings) are not listed on purpose.
 */
const FIRST_READS: Record<string, ReadonlyArray<() => Promise<unknown>>> = {
  "/hospitals": [() => fetchHospitals(parseListQuery(new URLSearchParams()))],
  "/members": [() => fetchMembers(MEMBERS_QUERY), () => fetchMemberSummary()],
  "/admins": [() => fetchAdmins()],
  "/treatments": [() => fetchTreatments()],
  "/treatment-units": [() => fetchTreatmentUnits()],
  "/categories": [() => fetchCategoryBoard()],
};

const lastStart = new Map<string, number>();
const GAP_MS = 5000;

/** Warms up the first reads of the page behind `href`. Does nothing while the cache switch is off. */
export function prefetchRoute(href: string): void {
  if (!CACHE_ON) return;
  const q = href.search(/[?#]/);
  const route = q < 0 ? href : href.slice(0, q);
  const reads = FIRST_READS[route];
  if (!reads) return;
  const now = Date.now();
  if (now - (lastStart.get(route) ?? 0) < GAP_MS) return;
  lastStart.set(route, now);
  for (const read of reads) void read();
}
