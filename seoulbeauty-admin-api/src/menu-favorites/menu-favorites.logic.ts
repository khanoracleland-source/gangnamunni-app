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

/** Marks the admin as "been through the stars". An insert that changes a row (1) means this was the first time. */
export const initStateQuery = (adminId: number): Query => ({
  sql: 'INSERT IGNORE INTO gangnamunni_admin_menu_favorite_state (admin_id, initialized) VALUES (?, 1)',
  values: [adminId],
});

/** Stores one of the defaults (sort 10, 20, 30 as the old admin does); a key that is already there is left alone. */
export const insertDefaultQuery = (adminId: number, key: string, sort: number): Query => ({
  sql: 'INSERT IGNORE INTO gangnamunni_admin_menu_favorites (admin_id, menu_key, sort_order) VALUES (?, ?, ?)',
  values: [adminId, key, sort],
});

/** Removes the star; one changed row (1) means it was starred. */
export const removeQuery = (adminId: number, key: string): Query => ({
  sql: 'DELETE FROM gangnamunni_admin_menu_favorites WHERE admin_id = ? AND menu_key = ?',
  values: [adminId, key],
});

/** How many stars the admin has and the sort value for the next one (the old admin steps by 10). */
export const statsQuery = (adminId: number): Query => ({
  sql: 'SELECT COUNT(*) AS n, COALESCE(MAX(sort_order), 0) + 10 AS next_sort FROM gangnamunni_admin_menu_favorites WHERE admin_id = ?',
  values: [adminId],
});

export const addQuery = (adminId: number, key: string, sort: number): Query => ({
  sql: 'INSERT INTO gangnamunni_admin_menu_favorites (admin_id, menu_key, sort_order) VALUES (?, ?, ?)',
  values: [adminId, key, sort],
});
