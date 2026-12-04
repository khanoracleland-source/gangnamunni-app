import type { IconName } from "@/components/Icon";
import type { Features, Scope } from "./api";
import { BASE_PATH, PHP_BASE_URL } from "./config";
import type { Locale } from "./i18n";

export type Label = Record<Locale, string>;

export type MenuItem = {
  key: string;
  label: Label;
  icon: IconName;
  /**
   * "new": the page exists in this panel (href is a route inside this app, without basePath).
   * "legacy": still in the old panel; the item opens that page (href is a site-absolute path).
   */
  status: "new" | "legacy";
  href: string;
  /** A page of this panel that only a super admin can open (its API refuses everyone else). */
  superOnly?: boolean;
  /** Shown only to a super admin while the server has this switch on. */
  requires?: "archive" | "moderation" | "banners" | "categoryBoard";
};

export type MenuGroup = { key: string; label: Label; icon: IconName; items: MenuItem[] };

/** Where the old panel lives (same origin). */
const LEGACY = PHP_BASE_URL;

const L = (ko: string, en: string): Label => ({ ko, en });
const legacy = (key: string, file: string, ko: string, en: string, icon: IconName): MenuItem => ({
  key,
  label: L(ko, en),
  icon,
  status: "legacy",
  href: `${LEGACY}${file}`,
});

/**
 * The whole sidebar and the only place that lists pages: same groups and names as the old panel for
 * a super admin. Moving a page here means changing its item to status "new" with an in-app href.
 */
const MENU: MenuGroup[] = [
  {
    key: "home",
    label: L("대시보드", "Dashboard"),
    icon: "gauge",
    items: [
      { key: "dashboard", label: L("대시보드", "Dashboard"), icon: "gauge", status: "new", href: "/", superOnly: true },
    ],
  },
  {
    key: "hospital_register",
    label: L("병원 등록", "Hospital registration"),
    icon: "hospital",
    items: [
      { ...legacy("hospital_apply", "hospital_apply.php", "병원 등록 신청", "Hospital registration request", "clipboard"), superOnly: true },
    ],
  },
  {
    key: "content",
    label: L("콘텐츠 관리", "Content management"),
    icon: "collection",
    items: [
      legacy("hospitals", "admin_hospitals.php", "병원 관리", "Hospitals", "hospital"),
      { key: "hospital_archive", label: L("삭제 병원 보관함", "Archive"), icon: "collection", status: "new", href: "/hospital-archive", superOnly: true, requires: "archive" },
      legacy("doctors", "admin_doctors.php", "의사 관리", "Doctors", "people"),
      // 인력 관리(admin_personnel.php): 임시로 메뉴에서 숨김 — 다시 보이려면 아래 줄의 주석을 해제
      // legacy("personnel", "admin_personnel.php", "인력 관리", "Staff", "people"),
      { key: "content_review", label: L("콘텐츠 심사", "Content review"), icon: "shield", status: "new", href: "/moderation", requires: "moderation" },
      { key: "banners", label: L("배너 관리", "Banners"), icon: "image", status: "new", href: "/banners", superOnly: true, requires: "banners" },
    ],
  },
  // 광고 관리: 새 관리자 페이지에서는 임시로 메뉴에서 숨김 — 다시 보이려면 아래 블록의 주석을 해제
  // {
  //   key: "ad_management",
  //   label: L("광고 관리", "Ad management"),
  //   icon: "megaphone",
  //   items: [
  //     legacy("ad_pricing", "admin_ad_pricing.php", "광고 단가 관리", "Ad pricing", "coin"),
  //     legacy("ad_slots", "admin_ad_slots.php", "광고 슬롯 관리", "Ad slots", "collection"),
  //     legacy("ad_stats", "admin_ad_stats.php", "광고 통계", "Ad statistics", "chart"),
  //     legacy("advertisers", "admin_advertisers.php", "광고주 관리", "Advertisers", "building"),
  //     legacy("ad_settings", "admin_ad_settings.php", "광고·디스플레이 설정", "Ad and display settings", "gear"),
  //     legacy("promos", "admin_promos.php", "프로모션 관리", "Promotions", "tag"),
  //   ],
  // },
  {
    key: "wizard",
    label: L("신청 관리", "Request management"),
    icon: "clipboard",
    items: [
      legacy("bookings", "admin_bookings.php", "예약 관리", "Bookings", "calendar"),
      legacy("consultations", "admin_consultations.php", "상담 관리", "Consultations", "headset"),
    ],
  },
  {
    key: "treatment_mgmt",
    label: L("시술 관리", "Treatment management"),
    icon: "heart",
    items: [
      { ...legacy("treatment_units", "admin_treatment_units.php", "단위 관리", "Units", "tag"), superOnly: true },
      // Becomes a page of this panel (super admin only) once the server has the treatment master switched on.
      { ...legacy("treatment_master", "admin_treatments.php", "시술 마스터 관리", "Treatment master list", "heart"), superOnly: true },
      { key: "home_categories", label: L("홈 카테고리 관리", "Home categories"), icon: "tag", status: "new", href: "/categories", superOnly: true, requires: "categoryBoard" },
    ],
  },
  {
    key: "members_group",
    label: L("회원 관리", "Member management"),
    icon: "people",
    items: [{ key: "members", label: L("회원 관리", "Members"), icon: "people", status: "legacy", href: `${LEGACY}admin_members.php`, superOnly: true }],
  },
  {
    key: "customer_service",
    label: L("고객 서비스", "Customer service"),
    icon: "headset",
    items: [
      { ...legacy("points", "admin_points.php", "포인트 관리", "Points", "coin"), superOnly: true },
    ],
  },
  {
    key: "admin_notify_group",
    label: L("관리자 / 알림", "Admins and notifications"),
    icon: "shield",
    items: [
      legacy("admin_accounts", "admin_admins.php", "관리자 관리", "Admins", "shield"),
      { ...legacy("send_notification", "admin_send_notification.php", "회원 푸시 발송", "Send push to members", "phone"), superOnly: true },
    ],
  },
  {
    key: "stats_group",
    label: L("통계", "Statistics"),
    icon: "chart",
    items: [{ key: "signup_funnel", label: L("회원가입 단계 이탈", "Sign-up drop-off"), icon: "chart", status: "new", href: "/signup-funnel", superOnly: true }],
  },
  {
    key: "payment_group",
    label: L("결제 관리", "Payments"),
    icon: "card",
    items: [legacy("booking_revenue", "admin_booking_revenue.php", "예약 결제", "Booking payments", "card")],
  },
];

/**
 * Pages that exist in this panel once the server has switched them on: menu key -> route (without basePath).
 * `label`: the page's name here when it differs from the old panel's (the old name stays while the item opens the old page).
 */
const FEATURE_ROUTES: Record<"hospitals" | "doctors" | "treatments" | "treatmentUnits" | "hospitalApply" | "admins" | "bookings" | "consultations" | "payments" | "members" | "points" | "notifications", { key: string; href: string; label?: Label }> = {
  hospitals: { key: "hospitals", href: "/hospitals" },
  doctors: { key: "doctors", href: "/doctors" },
  hospitalApply: { key: "hospital_apply", href: "/hospital-apply" },
  treatments: { key: "treatment_master", href: "/treatments" },
  treatmentUnits: { key: "treatment_units", href: "/treatment-units" },
  admins: { key: "admin_accounts", href: "/admins" },
  bookings: { key: "bookings", href: "/bookings" },
  consultations: { key: "consultations", href: "/consultations" },
  payments: { key: "booking_revenue", href: "/payments", label: L("정산 관리", "Settlement") },
  members: { key: "members", href: "/members" },
  points: { key: "points", href: "/points" },
  notifications: { key: "send_notification", href: "/notifications" },
};

/**
 * The sidebar for one viewer.
 * - A page behind a feature switch is "new" only while the switch is on; otherwise it stays a link to the old panel.
 * - scope "own" (hospital accounts): only the pages of this panel they can open. Everything else is reached
 *   through the single "old admin" link, where the old panel applies its own permissions.
 * Before the viewer is known (features and scope are null) the menu is the full one with every switch off.
 */
export function buildMenu(features: Features | null, scope: Scope | null): MenuGroup[] {
  const routes = new Map<string, { href: string; label?: Label }>();
  if (features) {
    for (const name of Object.keys(FEATURE_ROUTES) as (keyof typeof FEATURE_ROUTES)[]) {
      if (features[name]) routes.set(FEATURE_ROUTES[name].key, FEATURE_ROUTES[name]);
    }
  }
  const showArchive = features?.archive === true && scope === "all";
  const showModeration = features?.moderation === true;
  const showBanners = features?.banners === true && scope === "all";
  const showCategoryBoard = features?.categoryBoard === true && scope === "all";
  const groups = MENU.map((group) => ({
    ...group,
    items: group.items.filter((item) => (item.requires !== "archive" || showArchive) && (item.requires !== "moderation" || showModeration) && (item.requires !== "banners" || showBanners) && (item.requires !== "categoryBoard" || showCategoryBoard)).map((item): MenuItem => {
      const route = routes.get(item.key);
      return route ? { ...item, status: "new", href: route.href, label: route.label ?? item.label } : item;
    }),
  }));
  if (scope !== "own") return groups;
  return groups
    .map((group) => ({ ...group, items: group.items.filter((item) => item.status === "new" && !item.superOnly) }))
    .filter((group) => group.items.length > 0);
}

/**
 * An old-admin page path (e.g. the link of an alert) that already has a page in this panel for this viewer:
 * the new page's full path (with basePath), else null. A link with a query or hash is never mapped (its meaning
 * would be lost), and a page the viewer cannot open here stays a link to the old admin.
 */
export function newPageFor(oldPath: string, features: Features | null, scope: Scope | null): string | null {
  if (!features || /[?#]/.test(oldPath)) return null;
  const old = buildMenu(null, null).flatMap((g) => g.items).find((i) => i.status === "legacy" && i.href === oldPath);
  if (!old) return null;
  const now = buildMenu(features, scope).flatMap((g) => g.items).find((i) => i.key === old.key);
  return now && now.status === "new" ? `${BASE_PATH}${now.href}` : null;
}

/** Is `pathname` (basePath already removed, as usePathname returns it) the page `href` or one below it? */
export function isActiveRoute(pathname: string, href: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (href === "/") return path === "/";
  return path === href || path.startsWith(`${href}/`);
}

/** Where the brand link and "home" lead: hospital accounts have no dashboard. */
export const homeRoute = (scope: Scope | null): string => (scope === "own" ? "/hospitals" : "/");

/** The group at the top of the sidebar that holds the pages this admin has starred. */
export const FAVORITES_GROUP_KEY = "important";
const FAVORITES_LABEL = L("주요 메뉴", "Main menu");

/**
 * The sidebar with the starred pages gathered into a "주요 메뉴" group at the top, in the order they were starred.
 * A starred page leaves the group it belongs to (a group left empty disappears); a key that matches no page of this viewer is ignored,
 * so a star on a page the admin cannot open never shows. With no starred page the menu is returned as it is.
 */
export function withFavorites(groups: MenuGroup[], keys: readonly string[]): MenuGroup[] {
  if (keys.length === 0) return groups;
  const wanted = new Set(keys);
  const found = new Map<string, MenuItem>();
  for (const group of groups) {
    for (const item of group.items) {
      if (wanted.has(item.key) && !found.has(item.key)) found.set(item.key, item);
    }
  }
  const starred = keys.map((k) => found.get(k)).filter((i): i is MenuItem => i !== undefined);
  if (starred.length === 0) return groups;
  const rest = groups
    .map((group) => ({ ...group, items: group.items.filter((item) => !wanted.has(item.key)) }))
    .filter((group) => group.items.length > 0);
  return [{ key: FAVORITES_GROUP_KEY, label: FAVORITES_LABEL, icon: "star", items: starred }, ...rest];
}
