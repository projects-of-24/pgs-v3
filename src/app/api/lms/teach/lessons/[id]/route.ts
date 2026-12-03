import { removeLmsObjects } from "@/features/lms/lms-course-data";
import { callRpc, courseIdOf, idParam, readBody, teachAction } from "@/features/lms/lms-teach-api";

type Context = { params: Promise<{ id: string }> };

/** PATCH /api/lms/teach/lessons/:id { title?, body?, duration_seconds?, is_required?, is_free_preview?, lesson_type?, section_id? } */
export async function PATCH(request: Request, { params }: Context) {
  return teachAction(async ({ supabase }) => {
    const id = await idParam(params);
    const courseId = await courseIdOf(supabase, "lms_lessons", id);
    await callRpc(supabase, "lms_teach_lesson_update", { p_id: id, p_values: await readBody(request, 120_000) });
    return { courseId };
  });
}

/** DELETE /api/lms/teach/lessons/:id — with its files. */
export async function DELETE(_request: Request, { params }: Context) {
  return teachAction(async ({ supabase }) => {
    const id = await idParam(params);
    const courseId = await courseIdOf(supabase, "lms_lessons", id);
    await removeLmsObjects(await callRpc<string[]>(supabase, "lms_teach_lesson_delete", { p_id: id }));
    return { courseId };
  });
}
