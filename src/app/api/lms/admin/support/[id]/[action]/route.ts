import { adminAction } from "@/features/lms/lms-admin-api";
import { LmsHttpError, requireUuidParam } from "@/features/lms/lms-server";
import { callRpc, readBody, stringField } from "@/features/lms/lms-teach-api";

type Context = { params: Promise<{ id: string; action: string }> };

/**
 * POST /api/lms/admin/support/:id/reply { body }                  — answer the creator
 * POST /api/lms/admin/support/:id/set { status?, priority?, take? } — change status / priority, take the ticket
 */
export async function POST(request: Request, { params }: Context) {
  const { id: rawId, action } = await params;
  return adminAction("lms-admin-support", async (supabase) => {
    const id = requireUuidParam(rawId);
    const input = await readBody(request, 12_000);
    if (action === "reply") {
      await callRpc(supabase, "lms_admin_ticket_reply", { p_ticket: id, p_body: stringField(input, "body") });
    } else if (action === "set") {
      await callRpc(supabase, "lms_admin_ticket_set", {
        p_ticket: id,
        p_status: stringField(input, "status") || null,
        p_priority: stringField(input, "priority") || null,
        p_take: input.take === true
      });
    } else {
      throw new LmsHttpError(404, "Not found.");
    }
  });
}
