import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { LMS_SIGNATURE_MAX_BYTES } from "@/features/lms/lms-certificates";
import { LMS_SIGNATURE_BUCKET } from "@/features/lms/lms-certificates-data";
import { lmsSignatureMatches } from "@/features/lms/lms-files";
import { lmsApiError, lmsDatabaseError, LmsHttpError, requireLmsMenu } from "@/features/lms/lms-server";

const EXTENSIONS: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

/**
 * POST /api/lms/teach/signature (multipart: file) — the creator's certificate signature.
 * The server checks type, size and the first bytes, stores it privately under the creator's id,
 * and records it as waiting for an LMS admin.
 */
export async function POST(request: Request) {
  try {
    const context = await requireLmsMenu("lms-teach-certificates");
    if (Number(request.headers.get("content-length") ?? 0) > LMS_SIGNATURE_MAX_BYTES + 16_000) {
      throw new LmsHttpError(422, "A signature can be up to 250 KB.");
    }
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      throw new LmsHttpError(400, "Choose a picture to upload.");
    }
    const file = form.get("file");
    if (!(file instanceof File) || file.size < 1) throw new LmsHttpError(422, "Choose a picture to upload.");
    const extension = EXTENSIONS[file.type];
    if (!extension) throw new LmsHttpError(422, "Use a PNG, JPEG or WebP picture.");
    if (file.size > LMS_SIGNATURE_MAX_BYTES) throw new LmsHttpError(422, "A signature can be up to 250 KB.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!lmsSignatureMatches(bytes.slice(0, 64), file.type)) {
      throw new LmsHttpError(422, "That file doesn't look like a PNG, JPEG or WebP picture.");
    }

    const path = `${context.user.id}/${randomUUID()}.${extension}`;
    const storage = createSupabaseAdminClient().storage.from(LMS_SIGNATURE_BUCKET);
    const stored = await storage.upload(path, bytes, { contentType: file.type, cacheControl: "0", upsert: false });
    if (stored.error) throw new LmsHttpError(400, "Unable to store the signature. Try again.");

    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("lms_teach_signature_add", { p_path: path, p_size: file.size });
    if (error) {
      await storage.remove([path]).catch(() => undefined);
      throw lmsDatabaseError(error);
    }
    return NextResponse.json({ ok: true, id: data }, { status: 201 });
  } catch (error) {
    return lmsApiError(error);
  }
}
