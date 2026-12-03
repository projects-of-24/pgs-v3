import { adminAction } from "@/features/lms/lms-admin-api";
import { LmsHttpError, requireUuidParam } from "@/features/lms/lms-server";
import { callRpc, readBody, stringField } from "@/features/lms/lms-teach-api";

type Context = { params: Promise<{ id: string; action: string }> };

/**
 * POST /api/lms/teach/help/:id/reply { body } — the creator answers on their own ticket
 * POST /api/lms/teach/help/:id/close          — the creator closes it
 */
export async function POST(request: Request, { params }: Context) {
  const { id: rawId, action } = await params;
  return adminAction("lms-teach-help", async (supabase) => {
    const id = requireUuidParam(rawId);
    if (action === "reply") {
      const input = await readBody(request, 12_000);
      await callRpc(supabase, "lms_teach_ticket_reply", { p_ticket: id, p_body: stringField(input, "body") });
    } else if (action === "close") {
      await callRpc(supabase, "lms_teach_ticket_close", { p_ticket: id });
    } else {
      throw new LmsHttpError(404, "Not found.");
    }
  });
}
