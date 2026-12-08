import { after } from "next/server";
import { adminAction } from "@/features/lms/lms-admin-api";
import { openWebinarMeeting, webinarArgs } from "@/features/lms/lms-webinar-api";
import { runWebinarHandoff } from "@/features/lms/lms-webinar-handoff";
import { LmsHttpError, requireUuidParam } from "@/features/lms/lms-server";
import { callRpc, readBody, stringField } from "@/features/lms/lms-teach-api";

/** The Zoho handoff runs in after(); give it room beyond the default. */
export const maxDuration = 30;

type Context = { params: Promise<{ id: string; action: string }> };

/**
 * POST /api/lms/teach/webinars/:id/save    { …the form }  — change it while it waits for approval
 * POST /api/lms/teach/webinars/:id/cancel  { reason? } — an approved one is then deleted on Zoho Meeting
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
      after(() => runWebinarHandoff({ webinarId: id }));
    } else {
      throw new LmsHttpError(404, "Not found.");
    }
  });
}

/**
 * GET /api/lms/teach/webinars/:id/start — opens the Zoho meeting (the teacher's start link: they host), by redirect.
 * Any time from approval until it ends; no 15-minute window.
 */
export async function GET(_request: Request, { params }: Context) {
  const { id, action } = await params;
  if (action !== "start") return new Response("Not found.", { status: 404 });
  return openWebinarMeeting("lms-teach-webinars", "teach", id);
}
