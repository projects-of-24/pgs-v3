import { removeLmsObjects } from "@/features/lms/lms-course-data";
import { callRpc, courseIdOf, idParam, readBody, stringField, teachAction } from "@/features/lms/lms-teach-api";

type Context = { params: Promise<{ id: string }> };

/** PATCH /api/lms/teach/sections/:id { title, description? } */
export async function PATCH(request: Request, { params }: Context) {
  return teachAction(async ({ supabase }) => {
    const id = await idParam(params);
    const courseId = await courseIdOf(supabase, "lms_sections", id);
    const input = await readBody(request);
    await callRpc(supabase, "lms_teach_section_update", {
      p_id: id,
      p_title: stringField(input, "title"),
      p_description: stringField(input, "description")
    });
    return { courseId };
  });
}

/** DELETE /api/lms/teach/sections/:id — with its lessons and their files. */
export async function DELETE(_request: Request, { params }: Context) {
  return teachAction(async ({ supabase }) => {
    const id = await idParam(params);
    const courseId = await courseIdOf(supabase, "lms_sections", id);
    await removeLmsObjects(await callRpc<string[]>(supabase, "lms_teach_section_delete", { p_id: id }));
    return { courseId };
  });
}
