import "@/features/loopboard/loopboard-overview.css";
import "@/features/loopboard/loopboard-templates.css";
import "@/features/loopboard/loopboard-access.css";
import { AccessQueue } from "@/features/loopboard/access-queue";
import { listAccessQueue } from "@/features/loopboard/access-server";
import { requireStaffPermission } from "@/lib/staff-auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata = { title: "Loopboard access · PGS Workspace" };
export const dynamic = "force-dynamic";

/**
 * R4 (2026-12-29): super admin queue for Loopboard fellow access (loopboard.access.approve).
 * Requests oldest first → approve (may lower level or days) or decline; access in use → revoke.
 * TEMPORARY look until owner Figma.
 */
export default async function LoopboardAccessPage() {
  await requireStaffPermission("loopboard.access.approve");
  const rows = await listAccessQueue(await createSupabaseServerClient());
  return (
    <>
      <nav className="lb-ws__back" aria-label="Loopboard">
        <a href="/workspace/loopboard">← All students</a>
      </nav>
      <div className="lb-ov lb-tpl lb-acc">
        <header className="lb-ov__head">
          <p className="lb-ov__eyebrow">Workspace · Loopboard</p>
          <h1 className="lb-ov__title">Access requests</h1>
          <p className="lb-ov__lede">
            Mentors ask here when a colleague should help on a student&rsquo;s board. Access covers the board only: never the
            student&rsquo;s documents, notes or profile. It ends by itself on the last day.
          </p>
        </header>
        <AccessQueue initial={rows} />
      </div>
    </>
  );
}
