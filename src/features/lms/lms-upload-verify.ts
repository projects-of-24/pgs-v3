import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { LmsHttpError } from "@/features/lms/lms-server";
import { LMS_VIDEO_BUCKET, LMS_VIDEO_MAX_BYTES, lmsMimeForFileName, lmsSignatureMatches, lmsVideoMime, lmsVideoSignatureMatches, type LmsUploadPurpose } from "@/features/lms/lms-files";

const HEAD_BYTES = 64 * 1024;

/**
 * Checks an object the browser uploaded with a signed link: it is under this course, within the
 * size limit, and its first bytes match its type. Anything wrong is deleted and refused.
 * Reads only the first 64 KB (Range request), so large files are not pulled into memory.
 */
export async function verifyUploadedObject(options: {
  bucket: string;
  path: string;
  courseId: string;
  purpose: LmsUploadPurpose;
  maxBytes: number;
  fileName?: string;
}): Promise<{ mime: string; size: number }> {
  const { bucket, path, courseId, purpose, maxBytes } = options;
  if (!path || !path.startsWith(`${courseId}/`) || path.includes("..") || path.length > 400) {
    throw new LmsHttpError(422, "That file does not belong to this course.");
  }
  const storage = createSupabaseAdminClient().storage.from(bucket);
  const refuse = async (message: string): Promise<never> => {
    await storage.remove([path]).catch(() => undefined);
    throw new LmsHttpError(422, message);
  };

  const mime = lmsMimeForFileName(options.fileName ?? path, purpose) ?? lmsMimeForFileName(path, purpose);
  if (!mime) return refuse("That file type isn't allowed.");

  const signed = await storage.createSignedUrl(path, 60);
  if (!signed.data?.signedUrl) throw new LmsHttpError(422, "The upload didn't arrive. Try again.");

  let response: Response;
  try {
    response = await fetch(signed.data.signedUrl, { headers: { Range: `bytes=0-${HEAD_BYTES - 1}` }, cache: "no-store" });
  } catch {
    throw new LmsHttpError(400, "Unable to check the file. Try again.");
  }
  if (!response.ok) throw new LmsHttpError(422, "The upload didn't arrive. Try again.");

  const range = response.headers.get("content-range");
  const total = range ? Number(range.split("/")[1]) : Number(response.headers.get("content-length"));
  const head = new Uint8Array(await response.arrayBuffer()).slice(0, HEAD_BYTES);
  const size = Number.isFinite(total) && total > 0 ? total : head.byteLength;

  if (size <= 0) return refuse("That file is empty.");
  if (size > maxBytes) return refuse(purpose === "thumbnail" ? "Images can be up to 5 MB." : "Files can be up to 50 MB.");
  if (!lmsSignatureMatches(head, mime)) return refuse("That file doesn't look like the type its name says. Check it and try again.");
  return { mime, size };
}

/**
 * Checks a lesson video the browser uploaded to lms-videos: under this course and lesson, within
 * 50 MB, and its first bytes are a video of the type its name says. Anything wrong is deleted.
 */
export async function verifyUploadedVideo(options: { path: string; courseId: string; lessonId: string }): Promise<{ mime: string; size: number }> {
  const { path, courseId, lessonId } = options;
  if (!path || !path.startsWith(`${courseId}/${lessonId}/`) || path.includes("..") || path.length > 400) {
    throw new LmsHttpError(422, "That file does not belong to this lesson.");
  }
  const storage = createSupabaseAdminClient().storage.from(LMS_VIDEO_BUCKET);
  const refuse = async (message: string): Promise<never> => {
    await storage.remove([path]).catch(() => undefined);
    throw new LmsHttpError(422, message);
  };
  const mime = lmsVideoMime(path);
  if (!mime) return refuse("Use an MP4, MOV or WebM video.");

  const signed = await storage.createSignedUrl(path, 60);
  if (!signed.data?.signedUrl) throw new LmsHttpError(422, "The upload didn't arrive. Try again.");
  let response: Response;
  try {
    response = await fetch(signed.data.signedUrl, { headers: { Range: "bytes=0-4095" }, cache: "no-store" });
  } catch {
    throw new LmsHttpError(400, "Unable to check the video. Try again.");
  }
  if (!response.ok) throw new LmsHttpError(422, "The upload didn't arrive. Try again.");
  const range = response.headers.get("content-range");
  const total = range ? Number(range.split("/")[1]) : Number(response.headers.get("content-length"));
  const head = new Uint8Array(await response.arrayBuffer()).slice(0, 4096);
  const size = Number.isFinite(total) && total > 0 ? total : head.byteLength;
  if (size <= 0) return refuse("That file is empty.");
  if (size > LMS_VIDEO_MAX_BYTES) return refuse("Videos can be up to 50 MB for now.");
  if (!lmsVideoSignatureMatches(head, mime)) return refuse("That file doesn't look like a video. Check it and try again.");
  return { mime, size };
}
