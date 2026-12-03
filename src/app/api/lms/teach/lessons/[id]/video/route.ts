import { randomUUID } from "node:crypto";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { LmsHttpError } from "@/features/lms/lms-server";
import { callRpc, idParam, readBody, stringField, teachAction } from "@/features/lms/lms-teach-api";
import { checkLmsVideoRequest, LMS_VIDEO_BUCKET, storageNamePart } from "@/features/lms/lms-files";

type Context = { params: Promise<{ id: string }> };

/**
 * POST /api/lms/teach/lessons/:id/video { file_name, size } → { upload_url, path, content_type }
 * Step 1 of 2 (as OAS): a one-time signed link to put the file in the private lms-videos bucket.
 * Step 2 is POST /video/confirm, which hands it to VdoCipher.
 */
export async function POST(request: Request, { params }: Context) {
  return teachAction(async ({ supabase }) => {
    const id = await idParam(params);
    const input = await readBody(request, 2_000);
    const fileName = stringField(input, "file_name").slice(0, 255);
    const check = checkLmsVideoRequest(fileName, Number(input.size));
    if (!check.ok) throw new LmsHttpError(422, check.error);
    const courseId = await callRpc<string>(supabase, "lms_teach_video_target", { p_lesson: id });
    const path = `${courseId}/${id}/${randomUUID()}-${storageNamePart(fileName)}`;
    const { data, error } = await createSupabaseAdminClient().storage.from(LMS_VIDEO_BUCKET).createSignedUploadUrl(path);
    if (error || !data) throw new LmsHttpError(400, "Unable to start the upload. Try again.");
    return { courseId, extra: { upload_url: data.signedUrl, path, content_type: check.mime } };
  });
}

/** DELETE /api/lms/teach/lessons/:id/video — removes the video (deleted at VdoCipher unless another version uses it). */
export async function DELETE(_request: Request, { params }: Context) {
  return teachAction(async ({ supabase }) => {
    const id = await idParam(params);
    const courseId = await callRpc<string>(supabase, "lms_teach_video_target", { p_lesson: id });
    await callRpc(supabase, "lms_teach_video_remove", { p_lesson: id });
    return { courseId };
  });
}
