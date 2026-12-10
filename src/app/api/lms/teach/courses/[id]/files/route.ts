import { LMS_BUCKETS, LMS_MAX_BYTES, safeLmsFileName } from "@/features/lms/lms-files";
import { removeLmsObjects } from "@/features/lms/lms-course-data";
import { verifyUploadedObject } from "@/features/lms/lms-upload-verify";
import { callRpc, idParam, optionalUuid, readBody, stringField, teachAction } from "@/features/lms/lms-teach-api";

/**
 * POST /api/lms/teach/courses/:id/files { path, file_name, title?, lesson_id?, for_exercise? }
 * Confirms a file the browser uploaded: checks size and first bytes, then records it.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return teachAction(async ({ supabase }) => {
    const id = await idParam(params);
    const input = await readBody(request);
    const path = stringField(input, "path");
    const fileName = safeLmsFileName(stringField(input, "file_name"));
    const title = stringField(input, "title").trim() || fileName.replace(/\.[^.]+$/, "");
    const lessonId = optionalUuid(input, "lesson_id");
    // The caller must have created this course: everything below may delete the file at `path`.
    await callRpc<string>(supabase, "lms_teach_upload_target", { p_course: id });
    const verified = await verifyUploadedObject({
      bucket: LMS_BUCKETS.file,
      path,
      courseId: id,
      purpose: "file",
      maxBytes: LMS_MAX_BYTES.file,
      fileName
    });
    try {
      await callRpc(supabase, "lms_teach_resource_add", {
        p_course: id,
        p_lesson: lessonId,
        p_for_exercise: input.for_exercise === true,
        p_title: title.slice(0, 160),
        p_file_name: fileName,
        p_path: path,
        p_mime: verified.mime,
        p_size: verified.size
      });
    } catch (error) {
      await removeLmsObjects([path]);
      throw error;
    }
    return { courseId: id, status: 201 };
  });
}
