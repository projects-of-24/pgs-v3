import { adminAction } from "@/features/lms/lms-admin-api";
import { webinarArgs } from "@/features/lms/lms-webinar-api";
import { LmsHttpError, requireUuidParam } from "@/features/lms/lms-server";
import { callRpc, readBody, stringField } from "@/features/lms/lms-teach-api";

type Context = { params: Promise<{ id: string; action: string }> };

/**
 * POST /api/lms/teach/webinars/:id/save    { …the form }  — change it while it waits for approval
 * POST /api/lms/teach/webinars/:id/cancel  { reason? }
 * POST /api/lms/teach/webinars/:id/meeting — pending: the meeting provider is not chosen yet (409)
 */
export async function POST(request: Request, { params }: Context) {
  const { id: rawId, action } = await params;
  return adminAction("lms-teach-webinars", async (supabase) => {
    const id = requireUuidParam(rawId);
    const input = await readBody(request, 8_000);
    if (action === "save") {
      await callRpc(supabase, "lms_teach_webinar_save", { p_id: id, ...webinarArgs(input) });
    } else if (action === "cancel") {
      await callRpc(supabase, "lms_teach_webinar_cancel", { p_id: id, p_reason: stringField(input, "reason") || null });
    } else if (action === "meeting") {
      throw new LmsHttpError(409, "The join link waits for the meeting provider, which is not chosen yet.");
    } else {
      throw new LmsHttpError(404, "Not found.");
    }
  });
}
