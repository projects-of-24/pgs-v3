import "@/features/loopboard/loopboard-overview.css";
import "@/features/loopboard/loopboard-templates.css";
import "@/features/loopboard/loopboard-tags.css";
import { QuickRepliesManager } from "@/features/loopboard/quick-replies-manager";
import { TagsManager } from "@/features/loopboard/tags-manager";
import { listAllTags, listQuickReplies } from "@/features/loopboard/tags-server";
import { requireStaffPermission } from "@/lib/staff-auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata = { title: "Loopboard tags and quick replies · PGS Workspace" };
export const dynamic = "force-dynamic";

/**
 * B5 (2026-12-29): the shared Loopboard tag list. Admins and super admins (loopboard.tags.manage)
 * add, rename, recolour, reorder and archive tags; mentors tap them on cards.
 * B6: the same people edit the quick replies (staff, student, and reasons for asking a colleague).
 * TEMPORARY look until owner Figma.
 */
export default async function LoopboardTagsPage() {
  await requireStaffPermission("loopboard.tags.manage");
  const supabase = await createSupabaseServerClient();
  const [tags, replies] = await Promise.all([listAllTags(supabase), listQuickReplies(supabase)]);
  return (
    <>
      <nav className="lb-ws__back" aria-label="Loopboard">
        <a href="/workspace/loopboard">← All students</a>
      </nav>
      <div className="lb-ov lb-tpl">
        <header className="lb-ov__head">
          <p className="lb-ov__eyebrow">Workspace · Loopboard</p>
          <h1 className="lb-ov__title">Tags and quick replies</h1>
          <p className="lb-ov__lede">Shared lists every Loopboard uses: the tags people tap on cards, and the ready-made replies.</p>
        </header>
        <h2 className="lb-ov__title lb-tags-section-title" id="tags">Card tags</h2>
        <p className="lb-ov__lede">
          The tags mentors tap on cards. Up to 16 can be active and 6 can go on one card. Archived tags stay on the cards that
          have them but can&apos;t be added again.
        </p>
        <TagsManager initial={tags} />
        <h2 className="lb-ov__title lb-tags-section-title" id="quick-replies">Quick replies</h2>
        <p className="lb-ov__lede">Ready-made lines people tap to add to a reply. Nothing is sent until they press Reply, so they can still edit it.</p>
        <QuickRepliesManager initial={replies} />
      </div>
    </>
  );
}
