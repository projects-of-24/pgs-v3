import { callRpc, idParam, readBody, stringField, teachAction } from "@/features/lms/lms-teach-api";

/** POST /api/lms/teach/courses/:id/sections { title, description? } */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return teachAction(async ({ supabase }) => {
    const id = await idParam(params);
    const input = await readBody(request);
    await callRpc(supabase, "lms_teach_section_add", {
      p_course: id,
      p_title: stringField(input, "title"),
      p_description: stringField(input, "description")
    });
    return { courseId: id, status: 201 };
  });
}
