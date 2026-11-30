/** URL prefix the app is served under (next.config.ts basePath). */
export const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").trim() || "/admin-next";

/** Where the old (PHP) panel lives on the same origin. Relative image paths stored in the database are relative to it too. */
export const PHP_BASE_URL = "/hairwang/gangnamunni/";

/** PHP admin dashboard: it shows the login form when nobody is signed in. */
export const PHP_ADMIN_URL = process.env.NEXT_PUBLIC_ADMIN_PHP_LOGIN_URL || "/hairwang/gangnamunni/dashboard.php";

/** The old panel on purpose: the PHP dashboard sends everyone else to this panel, and `legacy` switches that off. */
export const PHP_LEGACY_URL = `${PHP_ADMIN_URL}${PHP_ADMIN_URL.includes("?") ? "&" : "?"}legacy=1`;

/** The PHP dashboard ends the admin session when it is opened with ?logout=1. */
export const PHP_LOGOUT_URL = `${PHP_ADMIN_URL}${PHP_ADMIN_URL.includes("?") ? "&" : "?"}logout=1`;

/** Same key and values ("light" | "dark") as the PHP admin, so both panels share the setting. */
export const THEME_STORAGE_KEY = "admin_theme";

/** How often the dashboard numbers are fetched again while the tab is visible. */
export const REFRESH_INTERVAL_MS = 60_000;

/** Build-time switch: 1 = the panel's own login page (/login) is where a signed-out visitor is sent; anything else = the PHP login (the old behaviour). */
export const NEST_LOGIN_ON = process.env.NEXT_PUBLIC_ADMIN_NEST_LOGIN === "1";

/** The panel's own login page. */
export const LOGIN_PATH = `${BASE_PATH}/login`;

/** The login page after signing out (it must not send the visitor straight back in). */
export const LOGIN_OUT_URL = `${LOGIN_PATH}?out=1`;

/**
 * Where a visitor without a session is sent. With the panel's own login on, that is /login with the page they were on
 * as `next`, so they come back to it after signing in; otherwise the PHP admin, which shows its login form.
 */
export function loginUrl(): string {
  if (!NEST_LOGIN_ON) return PHP_ADMIN_URL;
  if (typeof window === "undefined" || window.location.pathname.startsWith(LOGIN_PATH)) return LOGIN_PATH;
  return `${LOGIN_PATH}?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
}

/** Build-time switch: 1 = the login page offers "forgot password" (the e-mail code flow; the server needs ADMIN_NEST_RESET=1 too). */
export const NEST_RESET_ON = process.env.NEXT_PUBLIC_ADMIN_NEST_RESET === "1";

/**
 * Build-time switch: 1 = short in-memory cache for the rarely changing lists (see lib/cache.ts); anything else = every read goes
 * to the server, as before. Payments, points, bookings and other per-record pages are never cached.
 */
export const CACHE_ON = process.env.NEXT_PUBLIC_ADMIN_CACHE === "1";
