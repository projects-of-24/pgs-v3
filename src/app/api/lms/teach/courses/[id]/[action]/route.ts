import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { copyLmsThumbnail, loadLmsCourseDetail, removeLmsObjects } from "@/features/lms/lms-course-data";
import { lmsApiError, LmsHttpError, requireLmsMenu, requireUuidParam } from "@/features/lms/lms-server";
import { callRpc, flushLmsVideoTrash, readBody, stringField } from "@/features/lms/lms-teach-api";

type Context = { params: Promise<{ id: string; action: string }> };

/**
 * POST /api/lms/teach/courses/:id/duplicate      → { id, title } of the copy (as OAS: details, outcomes, sections,
 *                                                  lessons, exercises and the thumbnail; files and videos are not copied)
 * POST /api/lms/teach/courses/:id/discard        → removes a never-published course and its files
 * POST /api/lms/teach/courses/:id/submit { note? } → { result: "pending_review" | "published", course }
 * POST /api/lms/teach/courses/:id/withdraw       → takes it back from the review queue
 * POST /api/lms/teach/courses/:id/new-draft      → starts a draft of a live course
 * POST /api/lms/teach/courses/:id/discard-draft  → throws away the draft; the live version stays
 */
export async function POST(request: Request, { params }: Context) {
  try {
    await requireLmsMenu("lms-teach-courses");
    const { id: rawId, action } = await params;
    const id = requireUuidParam(rawId);
    const supabase = await createSupabaseServerClient();
    const withCourse = async (extra: Record<string, unknown> = {}) =>
      NextResponse.json({ ok: true, course: await loadLmsCourseDetail(id), ...extra });

    switch (action) {
      case "duplicate": {
        const copy = await callRpc<string>(supabase, "lms_teach_course_duplicate", { p_course: id });
        await copyLmsThumbnail(supabase, id, copy);
        const { data: made } = await supabase.from("lms_courses").select("title").eq("id", copy).maybeSingle();
        return NextResponse.json({ ok: true, id: copy, title: made?.title ?? null }, { status: 201 });
      }
      case "discard": {
        const paths = await callRpc<string[]>(supabase, "lms_teach_course_discard", { p_course: id });
        await removeLmsObjects(paths);
        await flushLmsVideoTrash(supabase);
        return NextResponse.json({ ok: true });
      }
      case "submit": {
        const note = stringField(await readBody(request, 4_000), "note");
        const result = await callRpc<string>(supabase, "lms_teach_course_submit", { p_course: id, p_note: note || null });
        return withCourse({ result });
      }
      case "withdraw":
        await callRpc(supabase, "lms_teach_course_withdraw", { p_course: id });
        return withCourse();
      case "new-draft":
        await callRpc(supabase, "lms_teach_course_new_draft", { p_course: id });
        return withCourse();
      case "discard-draft": {
        const paths = await callRpc<string[]>(supabase, "lms_teach_draft_discard", { p_course: id });
        await removeLmsObjects(paths);
        await flushLmsVideoTrash(supabase);
        return withCourse();
      }
      default:
        throw new LmsHttpError(404, "Not found.");
    }
  } catch (error) {
    return lmsApiError(error);
  }
}
