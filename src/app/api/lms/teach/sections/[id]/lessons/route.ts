import { callRpc, courseIdOf, idParam, readBody, stringField, teachAction } from "@/features/lms/lms-teach-api";

/** POST /api/lms/teach/sections/:id/lessons { type: article|video|exercise|download, title } */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return teachAction(async ({ supabase }) => {
    const id = await idParam(params);
    const courseId = await courseIdOf(supabase, "lms_sections", id);
    const input = await readBody(request);
    await callRpc(supabase, "lms_teach_lesson_add", {
      p_section: id,
      p_type_key: stringField(input, "type"),
      p_title: stringField(input, "title")
    });
    return { courseId, status: 201 };
  });
}
