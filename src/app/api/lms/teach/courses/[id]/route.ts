import { NextResponse } from "next/server";
import { isMyLmsCourse, loadLmsCourseDetail } from "@/features/lms/lms-course-data";
import { lmsApiError, LmsHttpError, requireLmsMenu } from "@/features/lms/lms-server";
import { callRpc, idParam, readBody, teachAction } from "@/features/lms/lms-teach-api";

type Context = { params: Promise<{ id: string }> };

/** GET /api/lms/teach/courses/:id — one of my courses with sections, lessons and files. */
export async function GET(_request: Request, { params }: Context) {
  try {
    const context = await requireLmsMenu("lms-teach-courses");
    const id = await idParam(params);
    const course = (await isMyLmsCourse(id, context.user.id)) ? await loadLmsCourseDetail(id) : null;
    if (!course) throw new LmsHttpError(404, "That course no longer exists.");
    return NextResponse.json({ ok: true, course });
  } catch (error) {
    return lmsApiError(error);
  }
}

/** PATCH /api/lms/teach/courses/:id { ...details to change } → { changed, course } */
export async function PATCH(request: Request, { params }: Context) {
  return teachAction(async ({ supabase }) => {
    const id = await idParam(params);
    const input = await readBody(request, 64_000);
    const changed = await callRpc<string[]>(supabase, "lms_teach_course_update", { p_course: id, p_values: input });
    return { courseId: id, extra: { changed: changed ?? [] } };
  });
}
