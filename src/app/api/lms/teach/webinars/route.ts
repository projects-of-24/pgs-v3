import { after } from "next/server";
import { adminAction } from "@/features/lms/lms-admin-api";
import { webinarArgs } from "@/features/lms/lms-webinar-api";
import { runWebinarHandoff } from "@/features/lms/lms-webinar-handoff";
import { callRpc, readBody } from "@/features/lms/lms-teach-api";

/** The "waiting for approval" email goes in after(); give it room beyond the default. */
export const maxDuration = 30;

/**
 * POST /api/lms/teach/webinars { title, description, scheduled_at | instant, duration_mins, max_seats, course_id }
 * It waits for approval; the admins with the Webinars menu are emailed straight away.
 */
export async function POST(request: Request) {
  return adminAction(
    "lms-teach-webinars",
    async (supabase) => {
      const input = await readBody(request, 8_000);
      const id = await callRpc<string>(supabase, "lms_teach_webinar_save", { p_id: null, ...webinarArgs(input) });
      after(() => runWebinarHandoff({ webinarId: id }));
      return { id };
    },
    201
  );
}
