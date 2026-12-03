import { callRpc, courseIdOf, idParam, readBody, stringField, teachAction } from "@/features/lms/lms-teach-api";

type Context = { params: Promise<{ id: string }> };

/** PATCH /api/lms/teach/outcomes/:id { text } */
export async function PATCH(request: Request, { params }: Context) {
  return teachAction(async ({ supabase }) => {
    const id = await idParam(params);
    const courseId = await courseIdOf(supabase, "lms_course_outcomes", id);
    await callRpc(supabase, "lms_teach_outcome_update", { p_id: id, p_text: stringField(await readBody(request), "text") });
    return { courseId };
  });
}

/** DELETE /api/lms/teach/outcomes/:id */
export async function DELETE(_request: Request, { params }: Context) {
  return teachAction(async ({ supabase }) => {
    const id = await idParam(params);
    const courseId = await courseIdOf(supabase, "lms_course_outcomes", id);
    await callRpc(supabase, "lms_teach_outcome_delete", { p_id: id });
    return { courseId };
  });
}
