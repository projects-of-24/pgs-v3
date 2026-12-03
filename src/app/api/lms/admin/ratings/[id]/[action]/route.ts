import { adminAction } from "@/features/lms/lms-admin-api";
import { LmsHttpError, requireUuidParam } from "@/features/lms/lms-server";
import { callRpc, readBody, stringField } from "@/features/lms/lms-teach-api";

type Context = { params: Promise<{ id: string; action: string }> };

/**
 * POST /api/lms/admin/ratings/:id/approve { kind: "rating" | "reply" }
 * POST /api/lms/admin/ratings/:id/reject  { kind, reason }   — the reason is shown to its writer
 * POST /api/lms/admin/ratings/:id/keep                       — close a report, the rating stays
 * POST /api/lms/admin/ratings/:id/hide | show                — hide a live rating, or show it again
 * For kind "reply", :id is the reply's id; otherwise the rating's.
 */
export async function POST(request: Request, { params }: Context) {
  const { id: rawId, action } = await params;
  return adminAction("lms-admin-ratings", async (supabase) => {
    const id = requireUuidParam(rawId);
    const input = await readBody(request, 4_000);
    const kind = stringField(input, "kind") === "reply" ? "reply" : "rating";
    if (action === "approve" || action === "reject") {
      await callRpc(supabase, "lms_admin_rating_decide", {
        p_kind: kind,
        p_id: id,
        p_approve: action === "approve",
        p_reason: action === "reject" ? stringField(input, "reason") : null
      });
    } else if (action === "keep") {
      await callRpc(supabase, "lms_admin_rating_report_decide", { p_id: id, p_hide: false });
    } else if (action === "hide" || action === "show") {
      await callRpc(supabase, "lms_admin_rating_hide", { p_id: id, p_hide: action === "hide" });
    } else {
      throw new LmsHttpError(404, "Not found.");
    }
  });
}
