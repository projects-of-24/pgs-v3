import { NextResponse } from "next/server";
import { listMyLmsCourses } from "@/features/lms/lms-course-data";
import { lmsApiError, requireLmsMenu } from "@/features/lms/lms-server";
import { callRpc, optionalUuid, readBody, stringField, teachAction } from "@/features/lms/lms-teach-api";

/** GET /api/lms/teach/courses — my courses. */
export async function GET() {
  try {
    const context = await requireLmsMenu("lms-teach-courses");
    return NextResponse.json({ ok: true, courses: await listMyLmsCourses(context.user.id) });
  } catch (error) {
    return lmsApiError(error);
  }
}

/** POST /api/lms/teach/courses { title, category_id?, level_id? } → the new course (draft). */
export async function POST(request: Request) {
  return teachAction(async ({ supabase }) => {
    const input = await readBody(request);
    const courseId = await callRpc<string>(supabase, "lms_teach_course_create", {
      p_title: stringField(input, "title"),
      p_category_id: optionalUuid(input, "category_id"),
      p_level_id: optionalUuid(input, "level_id")
    });
    return { courseId, status: 201 };
  });
}
