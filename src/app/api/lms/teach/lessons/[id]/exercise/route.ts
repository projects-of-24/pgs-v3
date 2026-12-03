import { removeLmsObjects } from "@/features/lms/lms-course-data";
import { callRpc, courseIdOf, idParam, readBody, stringField, teachAction } from "@/features/lms/lms-teach-api";

/**
 * PUT /api/lms/teach/lessons/:id/exercise { instructions }
 * Saves the lesson's exercise. Empty removes it (not on an Exercise lesson) and deletes its files.
 */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return teachAction(async ({ supabase }) => {
    const id = await idParam(params);
    const courseId = await courseIdOf(supabase, "lms_lessons", id);
    const paths = await callRpc<string[]>(supabase, "lms_teach_exercise_save", {
      p_lesson: id,
      p_instructions: stringField(await readBody(request, 60_000), "instructions")
    });
    await removeLmsObjects(paths);
    return { courseId };
  });
}
