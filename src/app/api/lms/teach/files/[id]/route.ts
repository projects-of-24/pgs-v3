import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { LMS_BUCKETS } from "@/features/lms/lms-files";
import { removeLmsObjects } from "@/features/lms/lms-course-data";
import { lmsApiError, LmsHttpError, requireLmsMenu, requireUuidParam } from "@/features/lms/lms-server";
import { callRpc, courseIdOf, idParam, readBody, stringField, teachAction } from "@/features/lms/lms-teach-api";

type Context = { params: Promise<{ id: string }> };

/** GET /api/lms/teach/files/:id — short signed download link (60 s), after an RLS read check. */
export async function GET(_request: Request, { params }: Context) {
  try {
    await requireLmsMenu("lms-teach-courses");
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

/** PATCH /api/lms/teach/files/:id { title } */
export async function PATCH(request: Request, { params }: Context) {
  return teachAction(async ({ supabase }) => {
    const id = await idParam(params);
    const courseId = await courseIdOf(supabase, "lms_resources", id);
    await callRpc(supabase, "lms_teach_resource_rename", { p_id: id, p_title: stringField(await readBody(request), "title") });
    return { courseId };
  });
}

/** DELETE /api/lms/teach/files/:id */
export async function DELETE(_request: Request, { params }: Context) {
  return teachAction(async ({ supabase }) => {
    const id = await idParam(params);
    const courseId = await courseIdOf(supabase, "lms_resources", id);
    const path = await callRpc<string | null>(supabase, "lms_teach_resource_delete", { p_id: id });
    if (path) await removeLmsObjects([path]);
    return { courseId };
  });
}
