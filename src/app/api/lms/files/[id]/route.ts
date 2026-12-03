import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { LMS_BUCKETS } from "@/features/lms/lms-files";
import { lmsApiError, LmsHttpError, requireAnyLmsMenu, requireUuidParam } from "@/features/lms/lms-server";

/**
 * GET /api/lms/files/:id — short signed download link (60 s) for the creator, a reviewer or a
 * course manager. The file row is read through RLS first, so only people who may see the
 * course get a link.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAnyLmsMenu(["lms-teach-courses", "lms-admin-review", "lms-admin-courses"]);
    const id = requireUuidParam((await params).id);
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase.from("lms_resources").select("storage_path,file_name").eq("id", id).eq("is_deleted", false).maybeSingle();
    const row = data as { storage_path?: string; file_name?: string } | null;
    if (!row?.storage_path) throw new LmsHttpError(404, "That file no longer exists.");
    const signed = await createSupabaseAdminClient()
      .storage.from(LMS_BUCKETS.file)
      .createSignedUrl(row.storage_path, 60, { download: row.file_name ?? true });
    if (!signed.data?.signedUrl) throw new LmsHttpError(404, "That file no longer exists.");
    return NextResponse.redirect(signed.data.signedUrl, 303);
  } catch (error) {
    return lmsApiError(error);
  }
}
