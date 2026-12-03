import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { checkLmsUploadRequest, LMS_BUCKETS, storageNamePart, type LmsUploadPurpose } from "@/features/lms/lms-files";
import { lmsApiError, LmsHttpError, requireLmsMenu } from "@/features/lms/lms-server";
import { callRpc, idParam, readBody, stringField } from "@/features/lms/lms-teach-api";

type Context = { params: Promise<{ id: string }> };

/**
 * POST /api/lms/teach/courses/:id/uploads { purpose: "thumbnail" | "file", file_name, size }
 * → a one-time signed upload link. The browser uploads straight to Supabase Storage (no file
 * goes through this server), then confirms with PUT /thumbnail or POST /files.
 */
export async function POST(request: Request, { params }: Context) {
  try {
    await requireLmsMenu("lms-teach-courses");
    const id = await idParam(params);
    const input = await readBody(request, 4_000);
    const purpose = input.purpose === "thumbnail" || input.purpose === "file" ? (input.purpose as LmsUploadPurpose) : null;
    if (!purpose) throw new LmsHttpError(422, "Say what the upload is for.");
    const fileName = stringField(input, "file_name").slice(0, 255);
    const size = typeof input.size === "number" ? input.size : Number.NaN;
    const check = checkLmsUploadRequest(purpose, fileName, size);
    if (!check.ok) throw new LmsHttpError(422, check.error);

    // Ownership + editable check in the database; returns the draft version the file goes under.
    const supabase = await createSupabaseServerClient();
    const versionId = await callRpc<string>(supabase, "lms_teach_upload_target", { p_course: id });
    const path = `${id}/${versionId}/${randomUUID()}-${storageNamePart(fileName)}`;

    const { data, error } = await createSupabaseAdminClient().storage.from(LMS_BUCKETS[purpose]).createSignedUploadUrl(path);
    if (error || !data) throw new LmsHttpError(400, "Unable to start the upload. Try again.");
    return NextResponse.json({ ok: true, path, upload_url: data.signedUrl, content_type: check.mime });
  } catch (error) {
    return lmsApiError(error);
  }
}
