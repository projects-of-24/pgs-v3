import { adminAction } from "@/features/lms/lms-admin-api";
import { callRpc, optionalUuid, readBody, stringField } from "@/features/lms/lms-teach-api";

/** POST /api/lms/teach/help { subject, details, course_id?, priority? } → { id } of the new ticket. */
export async function POST(request: Request) {
  return adminAction(
    "lms-teach-help",
    async (supabase) => {
      const input = await readBody(request, 12_000);
      const id = await callRpc<string>(supabase, "lms_teach_ticket_create", {
        p_subject: stringField(input, "subject"),
        p_details: stringField(input, "details"),
        p_course: optionalUuid(input, "course_id"),
        p_priority: stringField(input, "priority") || "normal"
      });
      return { id };
    },
    201
  );
}
