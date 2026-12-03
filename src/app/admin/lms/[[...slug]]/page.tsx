import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AdminPageHeader } from "@/components/admin-page-header";
import { isLmsNavKey, LMS_MENUS } from "@/features/lms/lms-menus";
import { loadMyLmsMenus, requireLmsMenuPage } from "@/features/lms/lms-server";
import "@/features/lms/lms-admin.css";

export const dynamic = "force-dynamic";

/**
 * Every LMS menu not built yet opens here ("Coming in phase N"), so the sidebar and the
 * permission ticks can be checked end to end. Built pages (Categories, Course template) have
 * their own route files, which win over this catch-all.
 */
export default async function LmsPlaceholderPage({ params }: { params: Promise<{ slug?: string[] }> }) {
  const { slug } = await params;
  const path = `/ops/lms${slug?.length ? `/${slug.join("/")}` : ""}`;

  if (path === "/ops/lms") {
    // No page of its own: open the first LMS menu this person has.
    const mine = await loadMyLmsMenus();
    const first = LMS_MENUS.find((menu) => isLmsNavKey(menu.key) && mine.has(menu.key));
    if (!first) notFound();
    redirect(first.href);
  }

  const menu = LMS_MENUS.find((item) => item.href === path);
  if (!menu || !isLmsNavKey(menu.key)) notFound();
  await requireLmsMenuPage(menu.key);

  const side = menu.group === "teach" ? "LMS (Creator)" : "LMS (Admin)";
  return (
    <div className="ops-page">
      <AdminPageHeader eyebrow={side} title={menu.label} description={menu.summary} />
      <div className="ops-lms">
        <div role="region" className="ops-lms-card ops-lms-soon" aria-labelledby="lms-soon-heading">
          <h2 id="lms-soon-heading">
            {menu.stub ? "No data yet" : `Coming in phase ${menu.phase}`}
            <span className="ops-lms-chip ops-lms-chip--phase">{menu.stub ? "Stub, as in OAS" : `Phase ${menu.phase}`}</span>
          </h2>
          <p style={{ margin: 0 }}>
            {menu.stub
              ? "OAS shows this menu with no data today, and so does PGS. It stays in the sidebar so the menu tick works."
              : "You have this menu, so it shows in your sidebar. The screen itself is built in a later phase."}
          </p>
          <div>
            <Link href="/ops" className="ops-lms-btn ops-lms-btn--ghost" style={{ textDecoration: "none" }}>
              Back to Dashboard
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
