import { callRpc, idParam, readBody, stringField, teachAction } from "@/features/lms/lms-teach-api";

/** POST /api/lms/teach/courses/:id/outcomes { text } */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return teachAction(async ({ supabase }) => {
    const id = await idParam(params);
    await callRpc(supabase, "lms_teach_outcome_add", { p_course: id, p_text: stringField(await readBody(request), "text") });
    return { courseId: id, status: 201 };
  });
}
