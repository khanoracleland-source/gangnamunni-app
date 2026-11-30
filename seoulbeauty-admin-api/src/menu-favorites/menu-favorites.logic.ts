import { Query } from '../hospitals/hospitals.logic';

/** What an admin who has never touched the stars sees (the same three as the old admin). */
export const DEFAULT_KEYS: readonly string[] = ['hospitals', 'bookings', 'booking_revenue'];
/** Most stars one admin can keep. */
export const MAX_FAVORITES = 100;

/** A menu key as the sidebar names it: lower-case letters, digits and "_" only, 1..80 characters. Anything else = null. */
export function keyOf(raw: unknown): string | null {
  return typeof raw === 'string' && /^[a-z0-9_]{1,80}$/.test(raw) ? raw : null;
}

/** The admin's starred keys in the order they were starred. */
export const listQuery = (adminId: number): Query => ({
  sql: 'SELECT menu_key FROM gangnamunni_admin_menu_favorites WHERE admin_id = ? ORDER BY sort_order ASC, id ASC',
  values: [adminId],
});

/** One row when the admin has been through the stars before (then an empty list means "none starred", not "defaults"). */
export const stateQuery = (adminId: number): Query => ({
  sql: 'SELECT initialized FROM gangnamunni_admin_menu_favorite_state WHERE admin_id = ? LIMIT 1',
  values: [adminId],
});

/** Keys to show: the stored ones; for an admin who never starred anything, the defaults first (stored ones, if any, after them). */
export function visibleKeys(stored: readonly string[], initialized: boolean): string[] {
  if (initialized) return [...stored];
  return [...DEFAULT_KEYS, ...stored.filter((k) => !DEFAULT_KEYS.includes(k))];
}
