import { adminAction } from "@/features/lms/lms-admin-api";
import { LmsHttpError, requireUuidParam } from "@/features/lms/lms-server";
import { callRpc, readBody, stringField } from "@/features/lms/lms-teach-api";

type Context = { params: Promise<{ id: string; action: string }> };

/**
 * POST /api/lms/teach/ratings/:id/reply  { reply }  — write or edit the one reply (it waits for approval)
 * POST /api/lms/teach/ratings/:id/report { reason } — report a live rating to the LMS team, once
 */
export async function POST(request: Request, { params }: Context) {
  const { id: rawId, action } = await params;
  return adminAction("lms-teach-ratings", async (supabase) => {
    const id = requireUuidParam(rawId);
    const input = await readBody(request, 8_000);
    if (action === "reply") {
      await callRpc(supabase, "lms_teach_rating_reply", { p_review: id, p_reply: stringField(input, "reply") });
    } else if (action === "report") {
      await callRpc(supabase, "lms_teach_rating_report", { p_review: id, p_reason: stringField(input, "reason") });
    } else {
      throw new LmsHttpError(404, "Not found.");
    }
  });
}
