import { adminAction } from "@/features/lms/lms-admin-api";
import { LmsHttpError, requireUuidParam } from "@/features/lms/lms-server";
import { callRpc, readBody, stringField } from "@/features/lms/lms-teach-api";

type Context = { params: Promise<{ id: string; action: string }> };

/**
 * POST /api/lms/admin/signatures/:id/approve
 * POST /api/lms/admin/signatures/:id/reject { reason }
 */
export async function POST(request: Request, { params }: Context) {
  const { id: rawId, action } = await params;
  return adminAction("lms-admin-completion", async (supabase) => {
    if (action !== "approve" && action !== "reject") throw new LmsHttpError(404, "Not found.");
    const input = await readBody(request, 2_000);
    await callRpc(supabase, "lms_admin_signature_decide", {
      p_id: requireUuidParam(rawId),
      p_approve: action === "approve",
      p_reason: action === "reject" ? stringField(input, "reason") : null
    });
  });
}
