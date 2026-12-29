import "@/features/loopboard/loopboard-overview.css";
import "@/features/loopboard/loopboard-templates.css";
import "@/features/loopboard/loopboard-tags.css";
import { TagsManager } from "@/features/loopboard/tags-manager";
import { listAllTags } from "@/features/loopboard/tags-server";
import { requireStaffPermission } from "@/lib/staff-auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata = { title: "Loopboard tags · PGS Workspace" };
export const dynamic = "force-dynamic";

/**
 * B5 (2026-12-29): the shared Loopboard tag list. Admins and super admins (loopboard.tags.manage)
 * add, rename, recolour, reorder and archive tags; mentors tap them on cards. TEMPORARY look until owner Figma.
 */
export default async function LoopboardTagsPage() {
  await requireStaffPermission("loopboard.tags.manage");
  const supabase = await createSupabaseServerClient();
  const tags = await listAllTags(supabase);
  return (
    <>
      <nav className="lb-ws__back" aria-label="Loopboard">
        <a href="/workspace/loopboard">← All students</a>
      </nav>
      <div className="lb-ov lb-tpl">
        <header className="lb-ov__head">
          <p className="lb-ov__eyebrow">Workspace · Loopboard</p>
          <h1 className="lb-ov__title">Card tags</h1>
          <p className="lb-ov__lede">
            The tags mentors tap on cards. Up to 16 can be active and 6 can go on one card. Archived tags stay on the cards that
            have them but can&apos;t be added again.
          </p>
        </header>
        <TagsManager initial={tags} />
      </div>
    </>
  );
}
