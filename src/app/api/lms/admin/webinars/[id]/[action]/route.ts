import { adminAction } from "@/features/lms/lms-admin-api";
import { LmsHttpError, requireUuidParam } from "@/features/lms/lms-server";
import { callRpc, readBody, stringField } from "@/features/lms/lms-teach-api";

type Context = { params: Promise<{ id: string; action: string }> };

/**
 * POST /api/lms/admin/webinars/:id/approve
 * POST /api/lms/admin/webinars/:id/reject { reason } — the creator sees it
 * POST /api/lms/admin/webinars/:id/cancel { reason? }
 */
export async function POST(request: Request, { params }: Context) {
  const { id: rawId, action } = await params;
  return adminAction("lms-admin-webinars", async (supabase) => {
    const id = requireUuidParam(rawId);
    const input = await readBody(request, 4_000);
    if (action === "approve" || action === "reject") {
      await callRpc(supabase, "lms_admin_webinar_decide", {
        p_id: id,
        p_approve: action === "approve",
        p_reason: action === "reject" ? stringField(input, "reason") : null
      });
    } else if (action === "cancel") {
      await callRpc(supabase, "lms_admin_webinar_cancel", { p_id: id, p_reason: stringField(input, "reason") || null });
    } else {
      throw new LmsHttpError(404, "Not found.");
    }
  });
}
