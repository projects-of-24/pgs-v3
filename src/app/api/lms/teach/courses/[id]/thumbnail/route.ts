import { LMS_BUCKETS, LMS_MAX_BYTES } from "@/features/lms/lms-files";
import { removeLmsObjects } from "@/features/lms/lms-course-data";
import { verifyUploadedObject } from "@/features/lms/lms-upload-verify";
import { callRpc, idParam, readBody, stringField, teachAction } from "@/features/lms/lms-teach-api";

type Context = { params: Promise<{ id: string }> };

/** PUT /api/lms/teach/courses/:id/thumbnail { path } — after the browser uploaded the image. */
export async function PUT(request: Request, { params }: Context) {
  return teachAction(async ({ supabase }) => {
    const id = await idParam(params);
    const path = stringField(await readBody(request, 2_000), "path");
    // The caller must have created this course: everything below may delete the file at `path`.
    await callRpc<string>(supabase, "lms_teach_upload_target", { p_course: id });
    await verifyUploadedObject({ bucket: LMS_BUCKETS.thumbnail, path, courseId: id, purpose: "thumbnail", maxBytes: LMS_MAX_BYTES.thumbnail });
    let old: string | null;
    try {
      old = await callRpc<string | null>(supabase, "lms_teach_course_set_thumbnail", { p_course: id, p_path: path });
    } catch (error) {
      await removeLmsObjects([`thumb:${path}`]);
      throw error;
    }
    if (old && old !== path) await removeLmsObjects([`thumb:${old}`]);
    return { courseId: id };
  });
}

/** DELETE /api/lms/teach/courses/:id/thumbnail */
export async function DELETE(_request: Request, { params }: Context) {
  return teachAction(async ({ supabase }) => {
    const id = await idParam(params);
    const old = await callRpc<string | null>(supabase, "lms_teach_course_set_thumbnail", { p_course: id, p_path: null });
    if (old) await removeLmsObjects([`thumb:${old}`]);
    return { courseId: id };
  });
}
