import { after } from "next/server";
import { adminAction } from "@/features/lms/lms-admin-api";
import { openWebinarMeeting } from "@/features/lms/lms-webinar-api";
import { runWebinarHandoff } from "@/features/lms/lms-webinar-handoff";
import { LmsHttpError, requireUuidParam } from "@/features/lms/lms-server";
import { callRpc, readBody, stringField } from "@/features/lms/lms-teach-api";

/** The Zoho handoff runs in after(); give it room beyond the default. */
export const maxDuration = 30;

type Context = { params: Promise<{ id: string; action: string }> };

/**
 * POST /api/lms/admin/webinars/:id/approve     — then it is set up on Zoho Meeting
 * POST /api/lms/admin/webinars/:id/reject      { reason } — the creator sees it
 * POST /api/lms/admin/webinars/:id/cancel      { reason? } — then it is deleted on Zoho Meeting
 * POST /api/lms/admin/webinars/:id/zoho-retry  — send a failed handoff to Zoho again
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
      if (action === "approve") after(() => runWebinarHandoff({ webinarId: id }));
    } else if (action === "cancel") {
      await callRpc(supabase, "lms_admin_webinar_cancel", { p_id: id, p_reason: stringField(input, "reason") || null });
      after(() => runWebinarHandoff({ webinarId: id }));
    } else if (action === "zoho-retry") {
      await callRpc(supabase, "lms_admin_webinar_handoff_retry", { p_id: id });
      after(() => runWebinarHandoff({ webinarId: id }));
    } else {
      throw new LmsHttpError(404, "Not found.");
    }
  });
}

/**
 * GET /api/lms/admin/webinars/:id/open — opens the Zoho meeting (the join link: check it as a participant), by redirect.
 * Any time from approval until it ends; no 15-minute window.
 */
export async function GET(_request: Request, { params }: Context) {
  const { id, action } = await params;
  if (action !== "open") return new Response("Not found.", { status: 404 });
  return openWebinarMeeting("lms-admin-webinars", "admin", id);
}
