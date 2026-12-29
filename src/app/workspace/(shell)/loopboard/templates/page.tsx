import "@/features/loopboard/loopboard-overview.css";
import "@/features/loopboard/loopboard-templates.css";
import { TemplatesManager } from "@/features/loopboard/templates-manager";
import { listTemplates } from "@/features/loopboard/templates-server";
import { can, requireStaffPermission } from "@/lib/staff-auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata = { title: "Loopboard templates · PGS Workspace" };
export const dynamic = "force-dynamic";

/**
 * B2 (2026-12-29): Loopboard card templates. A super admin (loopboard.templates.manage) builds them;
 * mentors see them here and apply one from a student's board, where every card arrives as a draft.
 * TEMPORARY look until owner Figma.
 */
export default async function LoopboardTemplatesPage() {
  const staff = await requireStaffPermission("student_workspace.read");
  const supabase = await createSupabaseServerClient();
  const templates = await listTemplates(supabase);
  const canManage = can(staff, "loopboard.templates.manage");
  return (
    <>
      <nav className="lb-ws__back" aria-label="Loopboard">
        <a href="/workspace/loopboard">← All students</a>
      </nav>
      <div className="lb-ov lb-tpl">
        <header className="lb-ov__head">
          <p className="lb-ov__eyebrow">Workspace · Loopboard</p>
          <h1 className="lb-ov__title">Templates</h1>
          <p className="lb-ov__lede">
            {canManage
              ? "Reusable sets of cards. Mentors apply one from a student's board; the cards arrive as drafts to review and publish."
              : "Reusable sets of cards made by a super admin. Apply one from a student's board: the cards arrive as drafts for you to review and publish."}
          </p>
        </header>
        <TemplatesManager initial={templates} canManage={canManage} />
      </div>
    </>
  );
}
