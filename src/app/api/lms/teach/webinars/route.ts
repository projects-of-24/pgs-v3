import { adminAction } from "@/features/lms/lms-admin-api";
import { webinarArgs } from "@/features/lms/lms-webinar-api";
import { callRpc, readBody } from "@/features/lms/lms-teach-api";

/** POST /api/lms/teach/webinars { title, description, scheduled_at, duration_mins, max_seats, course_id } — it waits for approval */
export async function POST(request: Request) {
  return adminAction(
    "lms-teach-webinars",
    async (supabase) => {
      const input = await readBody(request, 8_000);
      const id = await callRpc<string>(supabase, "lms_teach_webinar_save", { p_id: null, ...webinarArgs(input) });
      return { id };
    },
    201
  );
}
