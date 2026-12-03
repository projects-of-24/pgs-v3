import { adminAction } from "@/features/lms/lms-admin-api";
import { requireUuidParam } from "@/features/lms/lms-server";
import { callRpc, readBody, stringField } from "@/features/lms/lms-teach-api";

/** POST /api/lms/admin/access { student_id, course_id, reason } — give a published course. */
export async function POST(request: Request) {
  return adminAction(
    "lms-admin-access",
    async (supabase) => {
      const input = await readBody(request, 2_000);
      const id = await callRpc<string>(supabase, "lms_admin_access_give", {
        p_student: requireUuidParam(stringField(input, "student_id")),
        p_course: requireUuidParam(stringField(input, "course_id")),
        p_reason: stringField(input, "reason")
      });
      return { id };
    },
    201
  );
}
