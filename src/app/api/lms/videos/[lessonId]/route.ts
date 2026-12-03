import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { lmsApiError, LmsHttpError, requireAnyLmsMenu, requireUuidParam } from "@/features/lms/lms-server";
import { vdoOtp } from "@/features/lms/lms-vdocipher";

/**
 * GET /api/lms/videos/:lessonId → { otp, playbackInfo } for the VdoCipher player (5 minutes).
 * The lesson is read through RLS, so only the course's creator, reviewers and course managers
 * get one (learners come with the learner pages). The player shows the viewer's email as a
 * moving watermark.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ lessonId: string }> }) {
  try {
    const context = await requireAnyLmsMenu(["lms-teach-courses", "lms-admin-review", "lms-admin-courses"]);
    const id = requireUuidParam((await params).lessonId);
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase.from("lms_lessons").select("video_id,video_status").eq("id", id).eq("is_deleted", false).maybeSingle();
    const lesson = data as { video_id?: string | null; video_status?: string | null } | null;
    if (!lesson?.video_id) throw new LmsHttpError(404, "This lesson has no video.");
    if (lesson.video_status !== "ready") throw new LmsHttpError(422, "The video is still processing.");
    const play = await vdoOtp(lesson.video_id, context.user.email ?? context.displayName);
    return NextResponse.json({ ok: true, ...play }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return lmsApiError(error);
  }
}
