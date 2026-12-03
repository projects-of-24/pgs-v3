import { callRpc, courseIdOf, directionField, idParam, readBody, teachAction } from "@/features/lms/lms-teach-api";

/** POST /api/lms/teach/lessons/:id/move { direction: "up" | "down" } */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return teachAction(async ({ supabase }) => {
    const id = await idParam(params);
    const courseId = await courseIdOf(supabase, "lms_lessons", id);
    await callRpc(supabase, "lms_teach_lesson_move", { p_id: id, p_direction: directionField(await readBody(request, 1_000)) });
    return { courseId };
  });
}
