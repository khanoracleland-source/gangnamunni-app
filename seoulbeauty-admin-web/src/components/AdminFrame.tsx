"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import AlertBell from "./alerts/AlertBell";
import Icon from "./Icon";
import LangSelect from "./LangSelect";
import { fetchArchiveList, type Admin, type Features } from "@/lib/api";
import { ARCHIVE_DUE_EVENT } from "@/lib/archive";
import { signOutAndLeave } from "@/lib/auth";
import { BASE_PATH, NEST_LOGIN_ON, PHP_LEGACY_URL, PHP_LOGOUT_URL } from "@/lib/config";
import type { MessageKey } from "@/lib/i18n";
import { useLocale, useT } from "@/lib/locale";
import { buildMenu, FAVORITES_GROUP_KEY, withFavorites, homeRoute, isActiveRoute, type MenuItem } from "@/lib/menu";
import { prefetchRoute } from "@/lib/prefetch";
import { useMenuFavorites } from "@/lib/useMenuFavorites";
import { showUnitToast } from "./treatment-units/UnitToast";
import { getServerTheme, getTheme, setTheme, subscribeTheme } from "@/lib/theme";

const subscribeNever = () => () => {};

/** How a page tells the frame who is signed in. Null outside the frame (the login page has none). */
export const FrameSession = createContext<((admin: Admin, features: Features | null) => void) | null>(null);

/** Roles that have a translated name; any other role is shown as stored. */
const ROLE_KEYS = new Map<string, MessageKey>([
  ["super_admin", "role.super_admin"],
  ["hospital_super_admin", "role.hospital_super_admin"],
  ["hospital_admin", "role.hospital_admin"],
]);

/**
 * Top bar, grouped menu and drawer. It sits in the root layout, so it stays mounted while the admin moves between pages
 * (open groups, scroll position and the stars survive); each page only draws its own <main>.
 */
function AdminFrame({ children }: { children: ReactNode }) {
  // Who is signed in and what is switched on: reported by the page on screen, kept while the next page loads so the menu does not blink.
  const [session, setSession] = useState<{ admin: Admin | null; features: Features | null }>({ admin: null, features: null });
  const report = useCallback((next: Admin, nextFeatures: Features | null) => {
    setSession((prev) =>
      prev.admin !== null && JSON.stringify(prev.admin) === JSON.stringify(next) && JSON.stringify(prev.features) === JSON.stringify(nextFeatures) ? prev : { admin: next, features: nextFeatures },
    );
  }, []);
  const { admin, features } = session;
  const t = useT();
  const locale = useLocale();
  const pathname = usePathname();
  const theme = useSyncExternalStore(subscribeTheme, getTheme, getServerTheme);
  // The drawer state only matters below 1200px, where the menu is off-screen until opened.
  const [drawerOpen, setDrawerOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const drawerWasOpen = useRef(false);
  // False on the server and during hydration, true afterwards: the theme button depends on the saved
  // theme, which only the browser knows, so it is drawn after mount instead of guessed.
  const mounted = useSyncExternalStore(subscribeNever, () => true, () => false);
  // Groups the admin opened or closed by hand; the group of the current page and the first group start open.
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    if (drawerOpen) sidebarRef.current?.focus();
    else if (drawerWasOpen.current) menuButtonRef.current?.focus();
    drawerWasOpen.current = drawerOpen;
  }, [drawerOpen]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDrawerOpen(false);
        return;
      }
      if (e.key !== "Tab") return;
      const nav = sidebarRef.current;
      if (!nav) return;
      // Keep Tab inside the open drawer: wrap from the last control to the first and back.
      const items = Array.from(nav.querySelectorAll<HTMLElement>("a[href], summary, button:not([disabled])")).filter((el) => el.offsetParent !== null);
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === nav)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      } else if (!nav.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  const toggleGroup = (key: string) =>
    setToggled((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // The archive badge: how many deleted hospitals have a notice waiting. Asked only of a super admin with the archive switched on.
  const showArchive = admin?.scope === "all" && features?.archive === true;
  const [archiveDue, setArchiveDue] = useState(0);
  useEffect(() => {
    if (!showArchive) return;
    const controller = new AbortController();
    void fetchArchiveList(1, 10, controller.signal).then((res) => {
      if (!controller.signal.aborted && res.ok) setArchiveDue(res.data.dueCount);
    });
    const onDue = (e: Event) => {
      const n = (e as CustomEvent<number>).detail;
      if (typeof n === "number") setArchiveDue(n);
    };
    window.addEventListener(ARCHIVE_DUE_EVENT, onDue);
    return () => {
      controller.abort();
      window.removeEventListener(ARCHIVE_DUE_EVENT, onDue);
    };
  }, [showArchive]);
  const dueBadge = showArchive ? archiveDue : 0;

  const nextTheme = theme === "dark" ? "light" : "dark";
  const themeLabel = nextTheme === "dark" ? t("top.theme.dark") : t("top.theme.light");
  const displayName = admin ? admin.name || admin.username : "";
  const roleKey = admin ? ROLE_KEYS.get(admin.role) : undefined;
  const roleLabel = admin ? (roleKey ? t(roleKey) : admin.role) : "";
  const scope = admin ? admin.scope : null;
  // Until the signed-in admin is known (loading, 401/403/error screens) no page group is drawn: the role decides which ones may be shown.
  // A star the server did not take: the page is already back where it was, a toast says so and offers the same try again.
  const lastStar = useRef<{ key: string; at: number } | null>(null);
  const onStarFail = useCallback((key: string, retry: () => void) => {
    showUnitToast({
      tone: "error",
      message: t("menu.star.failed"),
      closeLabel: t("m.close"),
      action: { label: t("menu.star.retry"), onClick: () => { lastStar.current = { key, at: Date.now() }; retry(); } },
    });
  }, [t]);
  const fav = useMenuFavorites(admin !== null && features?.menuFavorites === true, onStarFail);
  const menu = useMemo(() => {
    if (!admin) return [];
    const base = buildMenu(features, scope);
    return fav.keys ? withFavorites(base, fav.keys) : base;
  }, [admin, features, scope, fav.keys]);
  // A star is drawn only once the starred pages are known; the page the admin is on keeps its place whatever group it sits in.
  const starred = new Set(fav.keys ?? []);
  // The first page group (not the stars) starts open.
  const firstGroup = menu.findIndex((g) => g.key !== FAVORITES_GROUP_KEY);
  // A starred page moves to another list and its button is built again: the keyboard focus goes back to it (for a moment after the press only).
  useLayoutEffect(() => {
    const last = lastStar.current;
    if (!last || Date.now() - last.at > 4000) return;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    sidebarRef.current?.querySelector<HTMLElement>(`[data-nav-star="${CSS.escape(last.key)}"]`)?.focus({ preventScroll: true });
  }, [fav.keys]);
  const starButton = (item: MenuItem, name: string) => {
    if (fav.keys === null) return null;
    const on = starred.has(item.key);
    const busy = fav.pending.has(item.key);
    return (
      <button
        type="button"
        className={`nav-star${on ? " is-on" : ""}${busy ? " is-pending" : ""}`}
        aria-pressed={on}
        aria-busy={busy || undefined}
        data-nav-star={item.key}
        aria-label={t("menu.star.label", { name })}
        title={on ? t("menu.star.remove") : t("menu.star.add")}
        onClick={() => { if (busy) return; lastStar.current = { key: item.key, at: Date.now() }; fav.toggle(item.key); }}
      >
        <Icon name="star" size={16} />
      </button>
    );
  };
  const renderItem = (item: MenuItem) => {
    const label = item.label[locale];
    const star = starButton(item, label);
    if (item.status === "new") {
      const active = isActiveRoute(pathname, item.href);
      return (
        <li key={item.key}>
          <div className={`nav-row${star ? " nav-row--star" : ""}${active ? " is-current" : ""}`}>
            {star}
            <Link
              href={item.href}
              className="nav-item"
              aria-current={active ? "page" : undefined}
              onClick={() => setDrawerOpen(false)}
              onMouseEnter={() => prefetchRoute(item.href)}
              onFocus={() => prefetchRoute(item.href)}
              onTouchStart={() => prefetchRoute(item.href)}
            >
              <span className="nav-item__label">{label}</span>
              {item.key === "hospital_archive" && dueBadge > 0 ? (
                <span className="nav-badge" role="img" aria-label={t("menu.archiveDue", { n: dueBadge })} title={t("menu.archiveDue", { n: dueBadge })}>{dueBadge}</span>
              ) : null}
            </Link>
          </div>
        </li>
      );
    }
    return (
      <li key={item.key}>
        <div className={`nav-row${star ? " nav-row--star" : ""}`}>
          {star}
          <a href={item.href} className="nav-item" title={t("menu.legacyHint")}>
            <span className="nav-item__label">{label}</span>
            <span className="tag">{t("menu.legacy")}</span>
          </a>
        </div>
      </li>
    );
  };

  return (
    <FrameSession.Provider value={report}>
      <a className="skip-link" href="#content">{t("skip")}</a>

      <div className="app">
        <header className="topbar">
          <button
            type="button"
            className="ibtn topbar__menu"
            ref={menuButtonRef}
            aria-label={drawerOpen ? t("menu.close") : t("menu.open")}
            aria-expanded={drawerOpen}
            aria-controls="sidebar"
            onClick={() => setDrawerOpen((v) => !v)}
          >
            <Icon name="menu" />
          </button>
          <Link href={homeRoute(scope)} className="brand">
            {/* eslint-disable-next-line @next/next/no-img-element -- fixed 32px static file, no optimizer needed */}
            <img className="brand__logo" src={`${BASE_PATH}/seoul_beauty_logo.png`} width={32} height={32} alt="서울미녀" />
            <span className="brand__name">{t("brand")}</span>
          </Link>

          <span className="spacer" />
          {admin ? <span className="who" title={displayName ? `${t("top.signedIn")}: ${displayName}` : t("top.signedIn")}>{roleLabel}</span> : null}
          <AlertBell enabled={admin !== null && features?.alerts === true} />
          <LangSelect />
          <a className="ibtn top-legacy" href={PHP_LEGACY_URL} title={t("top.legacyTitle")} aria-label={t("top.legacyTitle")}>
            <Icon name="external" />
            <span>{t("top.legacy")}</span>
          </a>
          <button
            type="button"
            className="ibtn"
            onClick={() => setTheme(nextTheme)}
            aria-label={mounted ? (nextTheme === "dark" ? t("top.theme.toDark") : t("top.theme.toLight")) : t("top.theme.toDark")}
            title={mounted ? themeLabel : undefined}
          >
            <Icon name={mounted && nextTheme === "light" ? "sun" : "moon"} />
          </button>
          {NEST_LOGIN_ON ? (
            <button type="button" className="ibtn" onClick={() => { void signOutAndLeave(); }} aria-label={t("top.logout")} title={t("top.logout")}>
              <Icon name="logout" />
            </button>
          ) : (
            <a className="ibtn" href={PHP_LOGOUT_URL} aria-label={t("top.logout")} title={t("top.logout")}>
              <Icon name="logout" />
            </a>
          )}
        </header>

        <nav id="sidebar" ref={sidebarRef} tabIndex={-1} className={drawerOpen ? "sidebar is-open" : "sidebar"} aria-label={t("menu.label")}>
          {admin ? (
            <p className="sidebar__who">
              <span>{t("top.signedIn")}</span>
              <b>{displayName || roleLabel}</b>
              {displayName ? <span>{roleLabel}</span> : null}
            </p>
          ) : null}
          <a className={scope === "own" || !admin ? "legacy-link legacy-link--always" : "legacy-link"} href={PHP_LEGACY_URL}>
            <Icon name="external" />
            <span>{t("state.legacy")}</span>
          </a>
          {menu.map((group, index) => {
            if (group.key === FAVORITES_GROUP_KEY) {
              return (
                <section key={group.key} className="nav-group nav-group--fav" aria-labelledby="nav-fav-title">
                  <h2 id="nav-fav-title" className="nav-fav__head">
                    <Icon name={group.icon} className="nav-fav__icon" />
                    <span className="nav-group__text">{group.label[locale]}</span>
                    <span className="nav-fav__count">{group.items.length}</span>
                  </h2>
                  <ul>{group.items.map(renderItem)}</ul>
                </section>
              );
            }
            const hasActive = group.items.some((item) => item.status === "new" && isActiveRoute(pathname, item.href));
            const open = (index === firstGroup || hasActive) !== toggled.has(group.key);
            return (
              <details
                key={group.key}
                className="nav-group"
                open={open}
                onToggle={(e) => {
                  if (e.currentTarget.open !== open) toggleGroup(group.key);
                }}
              >
                <summary>
                  <Icon name={group.icon} />
                  <span className="nav-group__text">{group.label[locale]}</span>
                  <Icon name="chevron" size={16} className="chev" />
                </summary>
                <ul>{group.items.map(renderItem)}</ul>
              </details>
            );
          })}
          {admin ? <p className="legend">{scope === "own" ? t("menu.legendOwn") : t("menu.legend")}</p> : null}
        </nav>
        {drawerOpen ? <div className="drawer-scrim" onClick={() => setDrawerOpen(false)} aria-hidden="true" /> : null}

        {children}
      </div>
    </FrameSession.Provider>
  );
}

/** The login page has no menu; every other page lives inside the frame. */
export default function AdminFrameHost({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (pathname === "/login" || pathname.startsWith("/login/")) return <>{children}</>;
  return <AdminFrame>{children}</AdminFrame>;
}
