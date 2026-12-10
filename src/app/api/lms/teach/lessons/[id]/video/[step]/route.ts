import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { LMS_VIDEO_BUCKET } from "@/features/lms/lms-files";
import { LmsHttpError, requireUuidParam } from "@/features/lms/lms-server";
import { callRpc, readBody, stringField, teachAction } from "@/features/lms/lms-teach-api";
import { verifyUploadedVideo } from "@/features/lms/lms-upload-verify";
import { isPublicUrl, vdoCreateUpload, vdoDelete, vdoImport, vdoStatus, type VdoDirectUpload } from "@/features/lms/lms-vdocipher";

/** How long VdoCipher's import link works (as OAS). */
const IMPORT_LINK_SECONDS = 6 * 60 * 60;

/**
 * POST /api/lms/teach/lessons/:id/video/confirm { path, seconds }
 *   Step 2 of 2 (as OAS): checks the uploaded file, asks VdoCipher to import it from a signed link,
 *   and the lesson shows Processing until VdoCipher is done. `seconds` is the length the browser read.
 * POST /api/lms/teach/lessons/:id/video/check
 *   Asks VdoCipher how the lesson's video is doing and records it (the editor asks while it waits;
 *   the webhook does the same when VdoCipher calls).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string; step: string }> }) {
  return teachAction(async ({ supabase }) => {
    const { id: rawId, step } = await params;
    const id = requireUuidParam(rawId);
    if (step === "confirm") {
      const input = await readBody(request, 2_000);
      const path = stringField(input, "path");
      const seconds = typeof input.seconds === "number" && Number.isFinite(input.seconds) ? Math.round(input.seconds) : 0;
      const courseId = await callRpc<string>(supabase, "lms_teach_video_target", { p_lesson: id });
      await verifyUploadedVideo({ path, courseId, lessonId: id });
      const storage = createSupabaseAdminClient().storage.from(LMS_VIDEO_BUCKET);
      const link = await storage.createSignedUrl(path, IMPORT_LINK_SECONDS);
      if (!link.data?.signedUrl) throw new LmsHttpError(400, "Unable to hand the video to VdoCipher. Try again.");
      const { data: lesson } = await supabase.from("lms_lessons").select("title").eq("id", id).maybeSingle();
      const title = String((lesson as { title?: string } | null)?.title ?? "Lesson video");
      // Hosted Supabase: VdoCipher imports from the signed link (as OAS). Local Supabase isn't
      // reachable from VdoCipher, so the browser posts our copy to VdoCipher's upload link instead.
      let direct: VdoDirectUpload | null = null;
      let videoId: string;
      try {
        if (isPublicUrl(link.data.signedUrl)) {
          videoId = await vdoImport(link.data.signedUrl, title);
        } else {
          direct = await vdoCreateUpload(title);
          videoId = direct.videoId;
        }
      } catch (error) {
        await storage.remove([path]).catch(() => undefined);
        throw error;
      }
      try {
        await callRpc(supabase, "lms_teach_video_set", { p_lesson: id, p_video_id: videoId, p_source: path, p_seconds: seconds });
      } catch (error) {
        await vdoDelete([videoId]);
        await storage.remove([path]).catch(() => undefined);
        throw error;
      }
      return {
        courseId,
        extra: { video_status: "processing", ...(direct ? { direct_upload: { uploadLink: direct.uploadLink, fields: direct.fields } } : {}) }
      };
    }
    if (step === "check") {
      const courseId = await callRpc<string>(supabase, "lms_teach_video_target", { p_lesson: id });
      const { data } = await supabase.from("lms_lessons").select("video_id").eq("id", id).maybeSingle();
      const videoId = (data as { video_id?: string | null } | null)?.video_id;
      if (!videoId) throw new LmsHttpError(422, "This lesson has no video yet.");
      const state = await vdoStatus(videoId);
      // Server-only, as the webhook: a creator cannot say a video is ready, only VdoCipher can.
      await callRpc(createSupabaseAdminClient(), "lms_video_mark_by_id", { p_video_id: videoId, p_status: state.status, p_seconds: state.seconds });
      return { courseId, extra: { video_status: state.status } };
    }
    throw new LmsHttpError(404, "Not found.");
  });
}
