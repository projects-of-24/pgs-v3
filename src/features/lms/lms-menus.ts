/**
 * LMS menus (OAS teacher portal → LMS (Creator), OAS admin portal → LMS (Admin)).
 * One list drives the Edit Permissions tree, the Studio sidebar, the route guard and the
 * "Coming in phase N" pages. Keys must match the staff_nav_grants check constraint
 * (supabase/migrations/20261203100000_lms_phase1_foundation.sql).
 */

export type LmsMenuGroup = "teach" | "admin-content" | "admin-people" | "admin-money" | "admin-admin";

export type LmsMenu = {
  key: string;
  label: string;
  /** Studio route (rewritten to /admin/lms/... by next.config). */
  href: string;
  group: LmsMenuGroup;
  /** Phase that builds the page; 1 = built now. */
  phase: 1 | 2 | 3 | 4;
  /** OAS shows "No data yet" for these; they stay stubs after Phase 4 too. */
  stub?: boolean;
  /** One line for the placeholder page. */
  summary: string;
};

export const LMS_TEACH_MENUS = [
  { key: "lms-teach-dashboard", label: "Creator dashboard", href: "/ops/lms/teach", group: "teach", phase: 4, summary: "Your courses, learners, ratings and open questions at a glance." },
  { key: "lms-teach-courses", label: "My courses", href: "/ops/lms/teach/courses", group: "teach", phase: 2, summary: "Build courses: details, outcomes, sections, lessons, files and VdoCipher videos." },
  { key: "lms-teach-discussions", label: "Discussions", href: "/ops/lms/teach/discussions", group: "teach", phase: 4, summary: "Answer learner questions on your courses." },
  { key: "lms-teach-ratings", label: "Ratings and reviews", href: "/ops/lms/teach/ratings", group: "teach", phase: 4, summary: "Read learner ratings and reply." },
  { key: "lms-teach-certificates", label: "Certificates", href: "/ops/lms/teach/certificates", group: "teach", phase: 4, summary: "Upload your signature for certificates and see its approval status." },
  { key: "lms-teach-webinars", label: "Webinars", href: "/ops/lms/teach/webinars", group: "teach", phase: 4, summary: "Schedule webinars and see sign-ups. The join link waits for the meeting provider." },
  { key: "lms-teach-students", label: "My students", href: "/ops/lms/teach/students", group: "teach", phase: 4, summary: "Who is on each of your courses and how far they are." },
  { key: "lms-teach-sales", label: "Sales", href: "/ops/lms/teach/sales", group: "teach", phase: 4, stub: true, summary: "No data yet, as in OAS." },
  { key: "lms-teach-coupons", label: "Coupons", href: "/ops/lms/teach/coupons", group: "teach", phase: 4, stub: true, summary: "No data yet, as in OAS." },
  { key: "lms-teach-help", label: "Help and support", href: "/ops/lms/teach/help", group: "teach", phase: 4, summary: "Raise a ticket with the LMS team and follow it." }
] as const satisfies readonly LmsMenu[];

export const LMS_ADMIN_MENUS = [
  { key: "lms-admin-overview", label: "LMS overview", href: "/ops/lms/admin", group: "admin-content", phase: 4, summary: "Courses, creators and learners in numbers." },
  { key: "lms-admin-template", label: "Course template", href: "/ops/lms/admin/course-template", group: "admin-content", phase: 1, summary: "The rules every course must meet before review." },
  { key: "lms-admin-review", label: "Review queue", href: "/ops/lms/admin/review-queue", group: "admin-content", phase: 3, summary: "Preview submitted courses, approve them or request changes." },
  { key: "lms-admin-webinars", label: "Webinars", href: "/ops/lms/admin/webinars", group: "admin-content", phase: 4, summary: "Approve or reject creator webinars and see sign-ups." },
  { key: "lms-admin-courses", label: "Course management", href: "/ops/lms/admin/courses", group: "admin-content", phase: 3, summary: "Every course: preview, archive and restore." },
  { key: "lms-admin-moderation", label: "Moderation", href: "/ops/lms/admin/moderation", group: "admin-content", phase: 4, stub: true, summary: "No data yet, as in OAS." },
  { key: "lms-admin-ratings", label: "Ratings and reviews", href: "/ops/lms/admin/ratings", group: "admin-content", phase: 4, summary: "Approve or reject learner reviews and decide reports." },
  { key: "lms-admin-completion", label: "Completion and certificates", href: "/ops/lms/admin/completion", group: "admin-content", phase: 4, summary: "What counts as completed, certificate wording, signature approvals." },
  { key: "lms-admin-categories", label: "Categories", href: "/ops/lms/admin/categories", group: "admin-content", phase: 1, summary: "Course categories and levels." },
  { key: "lms-admin-support", label: "Support desk", href: "/ops/lms/admin/support", group: "admin-people", phase: 4, summary: "Answer creator tickets." },
  { key: "lms-admin-creators", label: "Teachers", href: "/ops/lms/admin/creators", group: "admin-people", phase: 3, summary: "Teachers with their support person and locks." },
  { key: "lms-admin-learners", label: "Students", href: "/ops/lms/admin/learners", group: "admin-people", phase: 3, summary: "Students with their support person and locks." },
  { key: "lms-admin-access", label: "Course access", href: "/ops/lms/admin/course-access", group: "admin-people", phase: 3, summary: "Give or remove a course for a PGS student." },
  { key: "lms-admin-orders", label: "Orders and refunds", href: "/ops/lms/admin/orders", group: "admin-money", phase: 4, stub: true, summary: "No data yet, as in OAS." },
  { key: "lms-admin-analytics", label: "Analytics", href: "/ops/lms/admin/analytics", group: "admin-money", phase: 4, stub: true, summary: "No data yet, as in OAS." },
  { key: "lms-admin-audit", label: "LMS audit log", href: "/ops/lms/admin/audit", group: "admin-admin", phase: 4, summary: "Every LMS change: who, what, when." }
] as const satisfies readonly LmsMenu[];

export const LMS_MENUS: readonly LmsMenu[] = [...LMS_TEACH_MENUS, ...LMS_ADMIN_MENUS];

export type LmsNavKey = (typeof LMS_TEACH_MENUS)[number]["key"] | (typeof LMS_ADMIN_MENUS)[number]["key"];

export const LMS_NAV_KEYS = LMS_MENUS.map((menu) => menu.key) as LmsNavKey[];

export function isLmsNavKey(value: string): value is LmsNavKey {
  return (LMS_NAV_KEYS as string[]).includes(value);
}

export const LMS_ADMIN_SUBGROUPS: Array<{ group: LmsMenuGroup; label: string }> = [
  { group: "admin-content", label: "Content" },
  { group: "admin-people", label: "People" },
  { group: "admin-money", label: "Money" },
  { group: "admin-admin", label: "Admin" }
];

/** The menu a Studio path belongs to (longest href match), e.g. /ops/lms/teach/courses/x → My courses. */
export function lmsMenuForPath(pathname: string): LmsMenu | null {
  let best: LmsMenu | null = null;
  for (const menu of LMS_MENUS) {
    if (pathname === menu.href || pathname.startsWith(`${menu.href}/`)) {
      if (!best || menu.href.length > best.href.length) best = menu;
    }
  }
  return best;
}

/** Menus this person sees. Super Admin sees every LMS menu; others only their ticks. */
export function visibleLmsMenus(navGrants: readonly string[], isSuperAdmin: boolean): Set<LmsNavKey> {
  if (isSuperAdmin) return new Set(LMS_NAV_KEYS);
  return new Set(navGrants.filter(isLmsNavKey));
}
