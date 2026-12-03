import { NextResponse } from "next/server";
import { readJsonObject } from "@/lib/http";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { lmsApiError, lmsDatabaseError, LmsHttpError, requireLmsMenu } from "@/features/lms/lms-server";
import { loadLmsCourseTemplate } from "@/features/lms/lms-setup-data";
import { parseTemplateInput } from "@/features/lms/lms-template";

/** GET /api/lms/admin/course-template */
export async function GET() {
  try {
    await requireLmsMenu("lms-admin-template");
    return NextResponse.json({ ok: true, template: await loadLmsCourseTemplate() });
  } catch (error) {
    return lmsApiError(error);
  }
}

/** PUT /api/lms/admin/course-template { ...only the fields to change } → { changed: [...] } */
export async function PUT(request: Request) {
  try {
    await requireLmsMenu("lms-admin-template");
    const input = await readJsonObject(request, 8_000);
    const current = await loadLmsCourseTemplate();
    const parsed = parseTemplateInput(input, current);
    if (!parsed.ok) {
      const errors = Object.fromEntries(Object.entries(parsed.errors).filter((entry): entry is [string, string] => Boolean(entry[1])));
      throw new LmsHttpError(422, "Check the highlighted fields.", errors);
    }
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("lms_course_template_save", { p_values: parsed.values });
    if (error) throw lmsDatabaseError(error);
    return NextResponse.json({
      ok: true,
      changed: Array.isArray(data) ? data : [],
      template: await loadLmsCourseTemplate()
    });
  } catch (error) {
    return lmsApiError(error);
  }
}
