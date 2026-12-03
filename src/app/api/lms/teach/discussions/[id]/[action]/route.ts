import { adminAction } from "@/features/lms/lms-admin-api";
import { LmsHttpError, requireUuidParam } from "@/features/lms/lms-server";
import { callRpc, readBody, stringField } from "@/features/lms/lms-teach-api";

type Context = { params: Promise<{ id: string; action: string }> };

/**
 * POST /api/lms/teach/discussions/:id/reply { body } — answer the learner (the question is answered)
 * POST /api/lms/teach/discussions/:id/close | reopen
 */
export async function POST(request: Request, { params }: Context) {
  const { id: rawId, action } = await params;
  return adminAction("lms-teach-discussions", async (supabase) => {
    const id = requireUuidParam(rawId);
    if (action === "reply") {
      const input = await readBody(request, 8_000);
      await callRpc(supabase, "lms_teach_discussion_reply", { p_id: id, p_body: stringField(input, "body") });
    } else if (action === "close" || action === "reopen") {
      await callRpc(supabase, "lms_teach_discussion_close", { p_id: id, p_close: action === "close" });
    } else {
      throw new LmsHttpError(404, "Not found.");
    }
  });
}
