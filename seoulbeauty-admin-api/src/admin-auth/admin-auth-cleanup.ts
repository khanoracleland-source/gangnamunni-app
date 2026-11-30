/** Keeps the session and reset-code tables small: rows are kept a week after they stop being usable (for investigations), then removed. */
export const CLEANUP_KEEP_DAYS = 7;

export interface CleanupPool { query(sql: string, values?: unknown[]): Promise<unknown> }
const affected = (r: unknown): number => Number((Array.isArray(r) ? (r[0] as { affectedRows?: unknown } | undefined) : undefined)?.affectedRows) || 0;

export async function cleanupAuthTables(pool: CleanupPool, keepDays = CLEANUP_KEEP_DAYS): Promise<{ sessions: number; codes: number }> {
  const sessions = affected(await pool.query(
    'DELETE FROM gangnamunni_admin_sessions WHERE (expires_at < NOW() - INTERVAL ? DAY) OR (revoked_at IS NOT NULL AND revoked_at < NOW() - INTERVAL ? DAY)', [keepDays, keepDays]));
  const codes = affected(await pool.query('DELETE FROM gangnamunni_admin_reset_codes WHERE expires_at < NOW() - INTERVAL ? DAY', [keepDays]));
  return { sessions, codes };
}
